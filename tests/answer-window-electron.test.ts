import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";

/** Detached answer window (fork, 2026-12-29): the Electron side. */
const require = createRequire(import.meta.url);
const aw = require("../electron/answer-window.cjs") as {
	ANSWER_WINDOW_NAME: string;
	attachAnswerWindow: (win: unknown, deps: unknown) => {
		openRequest(details: { url: string; frameName: string }): null | { action: string; overrideBrowserWindowOptions?: Record<string, unknown> };
		setDropZone(raw: unknown): void;
		close(): void;
		setZoom(factor: number): void;
	};
	besideBounds: (main: Rect, workArea: Rect, size?: { width: number; height: number }) => Rect;
	dropZoneOnScreen: (zone: Rect | null, content: Rect, zoom: number) => Rect | null;
	parseBounds: (raw: unknown) => Rect | null;
	parseDropZone: (raw: unknown) => Rect | null;
	pointInside: (point: { x: number; y: number }, rect: Rect | null) => boolean;
	visibleOnSomeDisplay: (bounds: Rect, displays: Array<{ workArea: Rect }>) => boolean;
};
type Rect = { x: number; y: number; width: number; height: number };

const roots: string[] = [];
after(() => { for (const root of roots) rmSync(root, { recursive: true, force: true }); });

describe("answer window placement", () => {
	const work = { x: 0, y: 0, width: 1920, height: 1040 };
	it("opens to the right of the app window when there is room, else left, else inside its right edge", () => {
		assert.deepEqual(aw.besideBounds({ x: 100, y: 100, width: 1000, height: 800 }, work), { x: 1108, y: 260, width: 560, height: 640 });
		assert.deepEqual(aw.besideBounds({ x: 800, y: 100, width: 1000, height: 800 }, work), { x: 232, y: 260, width: 560, height: 640 });
		const full = aw.besideBounds({ x: 0, y: 0, width: 1920, height: 1040 }, work);
		assert.equal(full.x, 1920 - 560 - 24);
	});
	it("never exceeds the work area", () => {
		const small = { x: 0, y: 0, width: 400, height: 300 };
		const b = aw.besideBounds({ x: 0, y: 0, width: 400, height: 300 }, small);
		assert.ok(b.width <= 400 && b.height <= 300);
	});
	it("accepts only sane remembered bounds that are still reachable on a display", () => {
		assert.equal(aw.parseBounds(null), null);
		assert.equal(aw.parseBounds({ x: 0, y: 0, width: 100, height: 100 }), null, "below the minimum size");
		assert.equal(aw.parseBounds({ x: "1", y: 0, width: 500, height: 500 }), null);
		assert.deepEqual(aw.parseBounds({ x: 10.4, y: 20.6, width: 500, height: 600 }), { x: 10, y: 21, width: 500, height: 600 });
		const displays = [{ workArea: work }];
		assert.equal(aw.visibleOnSomeDisplay({ x: 100, y: 100, width: 500, height: 500 }, displays), true);
		assert.equal(aw.visibleOnSomeDisplay({ x: 5000, y: 100, width: 500, height: 500 }, displays), false, "a disconnected monitor's place is not reused");
	});
});

describe("drop spot geometry", () => {
	it("converts the renderer's CSS rectangle to screen DIPs with the zoom", () => {
		const zone = { x: 100, y: 500, width: 600, height: 150 };
		assert.deepEqual(aw.dropZoneOnScreen(zone, { x: 50, y: 40, width: 1200, height: 900 }, 1.25), { x: 175, y: 665, width: 750, height: 187.5 });
		assert.equal(aw.dropZoneOnScreen(null, { x: 0, y: 0, width: 1, height: 1 }, 1), null);
	});
	it("tests the pointer, edges included on the top/left only", () => {
		const r = { x: 10, y: 10, width: 100, height: 50 };
		assert.equal(aw.pointInside({ x: 10, y: 10 }, r), true);
		assert.equal(aw.pointInside({ x: 109, y: 59 }, r), true);
		assert.equal(aw.pointInside({ x: 110, y: 30 }, r), false);
		assert.equal(aw.pointInside({ x: 50, y: 30 }, null), false);
	});
	it("rejects malformed drop spots from the renderer", () => {
		assert.equal(aw.parseDropZone(undefined), null);
		assert.equal(aw.parseDropZone({ x: 0, y: 0, width: 0, height: 10 }), null);
		assert.equal(aw.parseDropZone({ x: 0, y: 0, width: Infinity, height: 10 }), null);
		assert.deepEqual(aw.parseDropZone({ x: 1, y: 2, width: 3, height: 4 }), { x: 1, y: 2, width: 3, height: 4 });
	});
});

class FakeContents extends EventEmitter {
	sent: Array<[string, unknown]> = [];
	zoom = 1;
	openHandler: unknown;
	send(channel: string, value: unknown) { this.sent.push([channel, value]); }
	getZoomFactor() { return this.zoom; }
	setZoomFactor(f: number) { this.zoom = f; }
	setWindowOpenHandler(h: unknown) { this.openHandler = h; }
}
class FakeWin extends EventEmitter {
	webContents = new FakeContents();
	destroyed = false; minimized = false; visible = true; closedCount = 0; menuBar = true;
	constructor(public bounds: Rect) { super(); }
	isDestroyed() { return this.destroyed; }
	isMinimized() { return this.minimized; }
	isVisible() { return this.visible; }
	getBounds() { return this.bounds; }
	getNormalBounds() { return this.bounds; }
	getContentBounds() { return this.bounds; }
	setMenuBarVisibility(v: boolean) { this.menuBar = v; }
	background = ""; overlay: unknown = null;
	setBackgroundColor(c: string) { this.background = c; }
	setTitleBarOverlay(o: unknown) { this.overlay = o; }
	focus() {}
	close() { this.closedCount++; this.emit("close"); this.destroyed = true; this.emit("closed"); }
}

function setup(platform = "win32") {
	const profileDir = mkdtempSync(path.join(tmpdir(), "lh-answer-"));
	roots.push(profileDir);
	const main = new FakeWin({ x: 0, y: 0, width: 1000, height: 800 });
	let cursor = { x: 0, y: 0 };
	const external: string[] = [];
	const controller = aw.attachAnswerWindow(main, {
		screen: {
			getCursorScreenPoint: () => cursor,
			getAllDisplays: () => [{ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }],
			getDisplayMatching: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }),
		},
		profileDir,
		chrome: () => ({ color: "#111111", symbolColor: "#eeeeee" }),
		openExternalLink: (url: string) => external.push(url),
		platform,
	});
	const open = () => {
		const answer = controller.openRequest({ url: "about:blank", frameName: aw.ANSWER_WINDOW_NAME });
		assert.equal(answer?.action, "allow");
		const child = new FakeWin(answer!.overrideBrowserWindowOptions as unknown as Rect);
		main.webContents.emit("did-create-window", child, { frameName: aw.ANSWER_WINDOW_NAME });
		return child;
	};
	return { main, controller, open, profileDir, external, setCursor: (p: { x: number; y: number }) => { cursor = p; } };
}

describe("answer window wiring", () => {
	it("allows only the named about:blank window, one at a time", () => {
		const f = setup();
		assert.equal(f.controller.openRequest({ url: "https://example.com", frameName: aw.ANSWER_WINDOW_NAME }), null);
		assert.equal(f.controller.openRequest({ url: "about:blank", frameName: "other" }), null);
		const child = f.open();
		assert.equal(child.menuBar, false);
		assert.equal(f.controller.openRequest({ url: "about:blank", frameName: aw.ANSWER_WINDOW_NAME })?.action, "deny", "a second request only focuses the open one");
	});

	it("has no native header: the OS buttons stay as an overlay in the app's colors, and follow theme changes", () => {
		const f = setup();
		const answer = f.controller.openRequest({ url: "about:blank", frameName: aw.ANSWER_WINDOW_NAME })!;
		assert.equal(answer.overrideBrowserWindowOptions!.titleBarStyle, "hidden");
		assert.deepEqual(answer.overrideBrowserWindowOptions!.titleBarOverlay, { color: "#111111", symbolColor: "#eeeeee" });
		const child = new FakeWin(answer.overrideBrowserWindowOptions as unknown as Rect);
		f.main.webContents.emit("did-create-window", child, { frameName: aw.ANSWER_WINDOW_NAME });
		(f.controller as unknown as { applyChrome(c: unknown): void }).applyChrome({ color: "#fafafa", symbolColor: "#111111" });
		assert.equal(child.background, "#fafafa");
		assert.deepEqual(child.overlay, { color: "#fafafa", symbolColor: "#111111" });
	});

	it("links inside the window open in the real browser and never navigate it", () => {
		const f = setup();
		const child = f.open();
		const handler = child.webContents.openHandler as (d: { url: string }) => { action: string };
		assert.equal(handler({ url: "https://example.com/a" }).action, "deny");
		let prevented = false;
		child.webContents.emit("will-navigate", { preventDefault: () => { prevented = true; } }, "https://example.com/b");
		assert.equal(prevented, true);
		assert.deepEqual(f.external, ["https://example.com/a", "https://example.com/b"]);
	});

	it("outlines the spot while the pointer is over it and reattaches on release there", () => {
		const f = setup();
		const child = f.open();
		f.controller.setDropZone({ x: 200, y: 600, width: 600, height: 150 });
		f.setCursor({ x: 50, y: 50 });
		child.emit("will-move");
		assert.deepEqual(f.main.webContents.sent, []);
		f.setCursor({ x: 400, y: 650 });
		child.emit("will-move");
		assert.deepEqual(f.main.webContents.sent, [["lh:answer-window:hover", true]]);
		child.emit("moved");
		assert.deepEqual(f.main.webContents.sent.slice(1), [["lh:answer-window:hover", false], ["lh:answer-window:dock", true]]);
	});

	it("a release anywhere else just moves the window", () => {
		const f = setup();
		const child = f.open();
		f.controller.setDropZone({ x: 200, y: 600, width: 600, height: 150 });
		f.setCursor({ x: 400, y: 650 });
		child.emit("will-move");
		f.setCursor({ x: 1500, y: 100 });
		child.emit("will-move");
		child.emit("moved");
		assert.ok(!f.main.webContents.sent.some(([channel]) => channel === "lh:answer-window:dock"));
		assert.deepEqual(f.main.webContents.sent.at(-1), ["lh:answer-window:hover", false]);
	});

	it("no drop spot (attached, or the renderer cleared it) never reattaches", () => {
		const f = setup();
		const child = f.open();
		f.setCursor({ x: 400, y: 650 });
		child.emit("will-move");
		child.emit("moved");
		assert.deepEqual(f.main.webContents.sent, []);
	});

	it("remembers where the window was closed and reopens it there", () => {
		const f = setup();
		const child = f.open();
		child.bounds = { x: 300, y: 200, width: 700, height: 500 };
		child.close();
		assert.deepEqual(JSON.parse(readFileSync(path.join(f.profileDir, "answer-window.json"), "utf8")), { x: 300, y: 200, width: 700, height: 500 });
		assert.ok(f.main.webContents.sent.some(([channel]) => channel === "lh:answer-window:closed"));
		const again = f.controller.openRequest({ url: "about:blank", frameName: aw.ANSWER_WINDOW_NAME });
		assert.equal(again?.action, "allow");
		assert.deepEqual({ ...again!.overrideBrowserWindowOptions, title: undefined, minWidth: undefined, minHeight: undefined, autoHideMenuBar: undefined, backgroundColor: undefined, titleBarStyle: undefined, titleBarOverlay: undefined, show: undefined },
			{ x: 300, y: 200, width: 700, height: 500, title: undefined, minWidth: undefined, minHeight: undefined, autoHideMenuBar: undefined, backgroundColor: undefined, titleBarStyle: undefined, titleBarOverlay: undefined, show: undefined });
	});

	it("follows the app zoom and closes with the app window or its reload", () => {
		const f = setup();
		f.main.webContents.zoom = 1.25;
		const child = f.open();
		assert.equal(child.webContents.zoom, 1.25);
		f.controller.setZoom(1.5);
		assert.equal(child.webContents.zoom, 1.5);
		f.main.webContents.emit("did-start-navigation", { isMainFrame: true, isSameDocument: false });
		assert.equal(child.closedCount, 1);
		const next = f.open();
		f.controller.close();
		assert.equal(next.closedCount, 1);
	});
});
