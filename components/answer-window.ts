"use client";

/**
 * DETACHED ANSWER WINDOW (fork, 2026-12-29). Desktop app only.
 *
 * The learner can move the whole answer dock (question, plugin editor,
 * "Your thinking"/"Your answer", Submit, and the dictation/model bar) into a
 * separate window, and bring it back by closing that window, by its reattach
 * icon, or by dragging the window onto the main window's old dock spot.
 *
 * How: the main window opens a same-origin about:blank child
 * (window.open, allowed only for ANSWER_WINDOW_NAME by electron/answer-window.cjs)
 * and the dock's DOM host node moves into it. React keeps rendering the same
 * tree through a portal into that host, so nothing remounts: drafts, staged
 * images, dictation and focus state survive both ways. The window stays open
 * across questions and follows whichever session the main window shows.
 */

import { getDetachedAnswerWindow, setDetachedAnswerWindow, subscribeDetachedAnswerWindow } from "./app-windows";

export const ANSWER_WINDOW_NAME = "lh-answer-dock";
export const ANSWER_WINDOW_TITLE = "LearnHarness — Answer";

/** The detach control exists only where the desktop bridge does. */
export function canDetachAnswer(): boolean {
	return typeof window !== "undefined" && !!window.lh?.answerWindow;
}

// ── The mounted dock's host node ──────────────────────────────────────
// One DockOverlay at a time owns the dock. Its host node sits in `slot` (in
// the main window) or in the answer window's slot while detached.
interface DockHost { host: HTMLElement; slot: HTMLElement }
let dock: DockHost | null = null;

/** Move the host into `target`; in the answer window it fills the window. */
function moveHost(host: HTMLElement, target: HTMLElement, detached: boolean): void {
	host.style.cssText = detached ? "display:flex;flex-direction:column;flex:1 1 auto;min-height:0;" : "";
	if (host.parentNode !== target) target.appendChild(host);
}

function place(): void {
	if (!dock) return;
	const open = getDetachedAnswerWindow();
	moveHost(dock.host, open?.slot ?? dock.slot, !!open);
}

/** DockOverlay registers its host and main-window slot; returns the unregister. */
export function registerDockHost(host: HTMLElement, slot: HTMLElement): () => void {
	const mine: DockHost = { host, slot };
	dock = mine;
	place();
	return () => {
		if (dock !== mine) return;
		dock = null;
		host.remove();
	};
}

// ── Drag-to-reattach hover ────────────────────────────────────────────
let hovering = false;
const hoverSubscribers = new Set<() => void>();
function setHovering(next: boolean) {
	if (hovering === next) return;
	hovering = next;
	for (const callback of [...hoverSubscribers]) callback();
}
export function getAnswerDropHover(): boolean { return hovering; }
export function subscribeAnswerDropHover(callback: () => void): () => void {
	hoverSubscribers.add(callback);
	return () => { hoverSubscribers.delete(callback); };
}

// ── The answer window's document ──────────────────────────────────────
const COPIED_HEAD = "style, link[rel~='stylesheet']";

/**
 * Prepare an about:blank child to show the app's dock: same styles, theme
 * classes and zoom variables as the main document, kept in sync while open.
 * Returns the slot for the dock host and the cleanup.
 */
export function prepareAnswerDocument(main: Document, child: Document): { slot: HTMLElement; dispose: () => void } {
	// Standards mode: about:blank starts in quirks mode, where percentage
	// heights (e.g. a question's `size-full`) stretch to the whole scroll area
	// and push the editor far below the question.
	if (child.compatMode === "BackCompat" && typeof child.open === "function") {
		child.open();
		child.write("<!DOCTYPE html><html><head></head><body></body></html>");
		child.close();
	}
	// Elements React and plugins create for this window come from the MAIN
	// document, so they carry the main window's prototypes: `instanceof
	// HTMLElement` and friends keep working in the app's own code.
	for (const name of ["createElement", "createElementNS", "createTextNode", "createComment", "createDocumentFragment", "createRange"] as const) {
		const original = (main[name] as (...args: unknown[]) => unknown).bind(main);
		Object.defineProperty(child, name, { configurable: true, value: original });
	}
	child.title = ANSWER_WINDOW_TITLE;
	const base = main.createElement("base");
	base.href = main.baseURI;
	child.head.append(base);
	const charset = main.createElement("meta");
	charset.setAttribute("charset", "utf-8");
	child.head.prepend(charset);

	const copies = new Map<Element, Element>();
	const copy = (node: Element) => {
		const clone = node.cloneNode(true) as Element;
		// Absolute href: the copy must not depend on the child's base URL.
		if (node.tagName === "LINK") (clone as HTMLLinkElement).href = (node as HTMLLinkElement).href;
		return clone;
	};
	const syncHead = () => {
		const wanted = [...main.head.querySelectorAll(COPIED_HEAD)];
		for (const [source, clone] of copies) {
			if (!wanted.includes(source)) { clone.remove(); copies.delete(source); }
		}
		for (const source of wanted) {
			const existing = copies.get(source);
			if (existing && existing.textContent === source.textContent) {
				child.head.append(existing); // keep cascade order
				continue;
			}
			existing?.remove();
			const clone = copy(source);
			copies.set(source, clone);
			child.head.append(clone);
		}
	};
	const syncAttributes = (from: Element, to: Element) => {
		for (const { name } of [...to.attributes]) if (!from.hasAttribute(name)) to.removeAttribute(name);
		for (const { name, value } of [...from.attributes]) if (to.getAttribute(name) !== value) to.setAttribute(name, value);
	};
	syncHead();
	syncAttributes(main.documentElement, child.documentElement);
	syncAttributes(main.body, child.body);

	const view = main.defaultView;
	const Observer = view?.MutationObserver ?? MutationObserver;
	const headObserver = new Observer(syncHead);
	headObserver.observe(main.head, { childList: true, subtree: true, characterData: true });
	const ROOT_STYLE = "display:flex;flex-direction:column;height:100dvh;overflow:hidden;";
	const root = main.createElement("div");
	root.dataset.answerWindowRoot = "";
	root.style.cssText = ROOT_STYLE;
	const slot = main.createElement("div");
	slot.dataset.answerWindowSlot = "";
	slot.style.cssText = "display:flex;flex-direction:column;flex:1 1 auto;min-height:0;";
	// Shown only while no session dock is mounted (e.g. on the home page).
	const empty = main.createElement("p");
	empty.dataset.answerWindowEmpty = "";
	empty.textContent = "Open a session in LearnHarness to answer here.";
	empty.className = "m-auto p-6 text-center text-sm text-muted-foreground";
	// No native title bar (like the app window): a thin strip to drag the
	// window by, as tall as the native minimize/maximize/close overlay.
	const titleBar = main.createElement("div");
	titleBar.dataset.answerWindowTitlebar = "";
	titleBar.className = "lh-drag";
	titleBar.style.cssText = "flex:none;height:env(titlebar-area-height, 32px);width:100%;";
	root.append(titleBar, slot, empty);
	child.body.append(root);
	const rootObserver = new Observer(() => {
		syncAttributes(main.documentElement, child.documentElement);
		syncAttributes(main.body, child.body);
	});
	rootObserver.observe(main.documentElement, { attributes: true });
	rootObserver.observe(main.body, { attributes: true });
	const emptyObserver = new Observer(() => { empty.hidden = slot.childElementCount > 0; });
	emptyObserver.observe(slot, { childList: true });
	empty.hidden = slot.childElementCount > 0;

	// A file dropped outside a drop target must never navigate the window.
	const stopNavigation = (event: Event) => { event.preventDefault(); };
	child.defaultView?.addEventListener("dragover", stopNavigation);
	child.defaultView?.addEventListener("drop", stopNavigation);

	return {
		slot,
		dispose() {
			headObserver.disconnect();
			rootObserver.disconnect();
			emptyObserver.disconnect();
		},
	};
}

// ── Open / reattach ───────────────────────────────────────────────────
let teardown: (() => void) | null = null;

/** Focus the first typing surface inside the dock host, in its own window. */
function focusDockField(): void {
	const host = dock?.host;
	if (!host) return;
	const field = host.querySelector<HTMLElement>("[contenteditable='true'], textarea, input:not([type='hidden'])");
	field?.focus({ preventScroll: true });
}

/** Move the dock into the answer window (opening it if needed). */
export function detachAnswer(): boolean {
	const bridge = typeof window === "undefined" ? undefined : window.lh?.answerWindow;
	if (!bridge) return false;
	const open = getDetachedAnswerWindow();
	if (open && !open.win.closed) { open.win.focus(); return true; }
	const win = window.open("about:blank", ANSWER_WINDOW_NAME);
	if (!win) return false;
	let prepared: ReturnType<typeof prepareAnswerDocument>;
	try { prepared = prepareAnswerDocument(document, win.document); }
	catch { win.close(); return false; }
	const onPageHide = () => reattachAnswer();
	win.addEventListener("pagehide", onPageHide);
	const offs = [
		bridge.onHover(setHovering),
		bridge.onDock(() => { reattachAnswer(); window.focus(); focusDockField(); }),
		bridge.onClosed(() => reattachAnswer()),
	];
	teardown = () => {
		for (const off of offs) off();
		prepared.dispose();
		try { win.removeEventListener("pagehide", onPageHide); } catch { /* closed */ }
		setHovering(false);
	};
	// Move first, then announce: subscribers measure the dock where it now is.
	if (dock) moveHost(dock.host, prepared.slot, true);
	setDetachedAnswerWindow({ win, slot: prepared.slot });
	win.focus();
	focusDockField();
	return true;
}

/** Put the dock back in the main window and close the answer window. */
export function reattachAnswer(): void {
	const open = getDetachedAnswerWindow();
	if (!open) return;
	// Move the host back BEFORE React hears about it and before the window
	// closes: its nodes never sit in a torn-down document.
	if (dock) moveHost(dock.host, dock.slot, false);
	setDetachedAnswerWindow(null);
	const done = teardown;
	teardown = null;
	done?.();
	window.lh?.answerWindow?.setDropZone(null);
	if (!open.win.closed) open.win.close();
}

export { getDetachedAnswerWindow, subscribeDetachedAnswerWindow };
