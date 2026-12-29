"use strict";

/* DETACHED ANSWER WINDOW (fork, 2026-12-29).
 *
 * The renderer moves the live answer dock into a same-origin child window
 * it opens with window.open("about:blank", ANSWER_WINDOW_NAME). That child
 * is the only window.open this app allows: one at a time, only from a
 * trusted app window, only about:blank. Everything else stays denied.
 *
 * Main owns the window's native side:
 *  - its size and place, remembered in the profile (answer-window.json);
 *    the first time it opens beside the app window;
 *  - drag-to-reattach: while the learner drags the window, the mouse pointer
 *    is tested against the main window's old dock spot (sent by the
 *    renderer in CSS px); the renderer outlines the spot while the pointer
 *    is inside it, and releasing there asks the renderer to reattach.
 */

const fs = require("node:fs");
const path = require("node:path");

const ANSWER_WINDOW_NAME = "lh-answer-dock";
const ANSWER_WINDOW_TITLE = "LearnHarness — Answer";
const DEFAULT_SIZE = { width: 560, height: 640 };
const MIN_SIZE = { width: 360, height: 300 };
// Linux emits only "move": the drag counts as released after this pause.
const LINUX_RELEASE_MS = 350;

/** A remembered bounds record, or null when unusable. */
function parseBounds(raw) {
	if (!raw || typeof raw !== "object") return null;
	const { x, y, width, height } = raw;
	if (![x, y, width, height].every(Number.isFinite)) return null;
	if (width < MIN_SIZE.width || height < MIN_SIZE.height || width > 20000 || height > 20000) return null;
	return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
}

/** True when enough of the rectangle lies on a display to grab its title bar. */
function visibleOnSomeDisplay(bounds, displays) {
	return displays.some(({ workArea: a }) => {
		const left = Math.max(bounds.x, a.x);
		const right = Math.min(bounds.x + bounds.width, a.x + a.width);
		const top = Math.max(bounds.y, a.y);
		const bottom = Math.min(bounds.y + 40, a.y + a.height);
		return right - left >= 80 && bottom - top >= 20;
	});
}

/** First placement: beside the app window (right, else left), else inside its right edge. */
function besideBounds(main, workArea, size = DEFAULT_SIZE) {
	const width = Math.min(size.width, workArea.width);
	const height = Math.min(size.height, workArea.height);
	const y = Math.min(Math.max(main.y + main.height - height, workArea.y), workArea.y + workArea.height - height);
	const gap = 8;
	if (main.x + main.width + gap + width <= workArea.x + workArea.width) return { x: main.x + main.width + gap, y, width, height };
	if (main.x - gap - width >= workArea.x) return { x: main.x - gap - width, y, width, height };
	return { x: Math.max(workArea.x, main.x + main.width - width - 24), y, width, height };
}

/** The renderer's drop spot (CSS px in the main viewport) in screen DIPs. */
function dropZoneOnScreen(zone, content, zoom) {
	if (!zone) return null;
	return {
		x: content.x + zone.x * zoom,
		y: content.y + zone.y * zoom,
		width: zone.width * zoom,
		height: zone.height * zoom,
	};
}

function pointInside(point, rect) {
	return !!rect && point.x >= rect.x && point.x < rect.x + rect.width && point.y >= rect.y && point.y < rect.y + rect.height;
}

/** A drop-zone message from the renderer, or null. */
function parseDropZone(raw) {
	if (raw === null || raw === undefined) return null;
	if (typeof raw !== "object") return null;
	const { x, y, width, height } = raw;
	if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return null;
	return { x, y, width, height };
}

function createBoundsStore(profileDir) {
	const file = path.join(profileDir, "answer-window.json");
	return {
		read() {
			try { return parseBounds(JSON.parse(fs.readFileSync(file, "utf8"))); }
			catch { return null; }
		},
		write(bounds) {
			const next = parseBounds(bounds);
			if (!next) return;
			try {
				const tmp = `${file}.${process.pid}.tmp`;
				fs.writeFileSync(tmp, `${JSON.stringify(next)}\n`);
				fs.renameSync(tmp, file);
			} catch { /* a lost place is not worth an error */ }
		},
	};
}

/**
 * Wire the answer window for one trusted app window. Returns the
 * window-open decision for setWindowOpenHandler, plus a zoom hook.
 */
function attachAnswerWindow(win, deps) {
	const { screen, profileDir, chrome, openExternalLink, attachContextMenu, Menu, platform = process.platform } = deps;
	const store = createBoundsStore(profileDir);
	let child = null;
	let zone = null;
	let hovering = false;
	let releaseTimer = null;
	let saveTimer = null;

	const send = (channel, value) => { if (!win.isDestroyed()) win.webContents.send(channel, value); };
	const setHover = (next) => {
		if (next === hovering) return;
		hovering = next;
		send("lh:answer-window:hover", next);
	};
	const pointerOverZone = () => {
		if (win.isDestroyed() || win.isMinimized() || !win.isVisible()) return false;
		const rect = dropZoneOnScreen(zone, win.getContentBounds(), win.webContents.getZoomFactor());
		return pointInside(screen.getCursorScreenPoint(), rect);
	};
	const onDragMove = () => {
		setHover(pointerOverZone());
		if (platform === "linux") {
			clearTimeout(releaseTimer);
			releaseTimer = setTimeout(onRelease, LINUX_RELEASE_MS);
		}
	};
	const onRelease = () => {
		clearTimeout(releaseTimer);
		const dock = pointerOverZone();
		setHover(false);
		if (dock) send("lh:answer-window:dock", true);
	};
	const saveSoon = () => {
		clearTimeout(saveTimer);
		saveTimer = setTimeout(() => { if (child && !child.isDestroyed()) store.write(child.getNormalBounds()); }, 400);
	};

	const placement = () => {
		const saved = store.read();
		if (saved && visibleOnSomeDisplay(saved, screen.getAllDisplays())) return saved;
		const main = win.getBounds();
		return besideBounds(main, screen.getDisplayMatching(main).workArea);
	};


	win.webContents.on("did-create-window", (created, details) => {
		if (details.frameName !== ANSWER_WINDOW_NAME) return;
		child = created;
		const current = created;
		current.setMenuBarVisibility(false);
		current.webContents.setZoomFactor(win.webContents.getZoomFactor());
		// Links inside the dock go to the real browser, like the app window.
		current.webContents.setWindowOpenHandler(({ url: target }) => { openExternalLink(target); return { action: "deny" }; });
		current.webContents.on("will-navigate", (event, target) => { event.preventDefault(); openExternalLink(target); });
		current.webContents.on("before-input-event", (event, input) => {
			// Zoom keys zoom the app; the renderer copies the factor here.
			if (input.type !== "keyDown" || !(input.meta || input.control)) return;
			if (["=", "+", "-", "0"].includes(input.key)) { event.preventDefault(); deps.zoomKey?.(input.key); }
		});
		attachContextMenu?.(current, { Menu });
		current.on("will-move", onDragMove);
		current.on("move", () => { if (platform === "linux") onDragMove(); saveSoon(); });
		current.on("moved", onRelease);
		current.on("resize", saveSoon);
		current.on("close", () => { if (!current.isDestroyed()) store.write(current.getNormalBounds()); });
		current.once("closed", () => {
			clearTimeout(releaseTimer);
			if (child === current) child = null;
			setHover(false);
			send("lh:answer-window:closed", true);
		});
	});

	const closeChild = () => { if (child && !child.isDestroyed()) child.close(); };
	win.webContents.on("did-start-navigation", (details) => {
		// A reload or navigation of the app page drops its dock; close the window it owned.
		if (details?.isMainFrame && !details.isSameDocument) closeChild();
	});
	win.once("closed", closeChild);

	return {
		/** setWindowOpenHandler's answer for this window, or null when not ours. */
		openRequest({ url, frameName }) {
			if (frameName !== ANSWER_WINDOW_NAME || (url !== "about:blank" && url !== "")) return null;
			if (child && !child.isDestroyed()) {
				// One answer window: focus the open one; the renderer keeps its handle.
				child.focus();
				return { action: "deny" };
			}
			return {
				action: "allow",
				overrideBrowserWindowOptions: {
					...placement(),
					title: ANSWER_WINDOW_TITLE,
					minWidth: MIN_SIZE.width,
					minHeight: MIN_SIZE.height,
					autoHideMenuBar: true,
					backgroundColor: chrome().color,
					// No native header, like the app window: the OS buttons stay as
					// an overlay and the page's top strip drags the window.
					...(platform === "darwin"
						? { titleBarStyle: "hiddenInset" }
						: { titleBarStyle: "hidden", titleBarOverlay: chrome() }),
					show: true,
				},
			};
		},
		/** The renderer's drop spot (main.cjs routes the IPC to its window). */
		setDropZone(raw) {
			zone = parseDropZone(raw);
			if (!zone) setHover(false);
		},
		/** The app window is closing: its answer window goes with it. */
		close: closeChild,
		/** Theme change: repaint the window background and the OS buttons. */
		applyChrome(colors) {
			if (!child || child.isDestroyed()) return;
			child.setBackgroundColor(colors.color);
			if (platform !== "darwin") child.setTitleBarOverlay(colors);
		},
		setZoom(factor) {
			if (child && !child.isDestroyed()) child.webContents.setZoomFactor(factor);
		},
	};
}

module.exports = {
	ANSWER_WINDOW_NAME,
	ANSWER_WINDOW_TITLE,
	attachAnswerWindow,
	besideBounds,
	dropZoneOnScreen,
	parseBounds,
	parseDropZone,
	pointInside,
	visibleOnSomeDisplay,
};
