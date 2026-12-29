/**
 * The app's renderer windows (fork, 2026-12-29): the main window and, while
 * the answer dock is detached, the answer window (components/answer-window.ts).
 *
 * The answer window is a same-origin child the main window scripts directly,
 * so one React tree draws into both. Code that listens on the global
 * `window`/`document` only hears the main window; anything the dock relies on
 * (keys, focus, outside clicks, selection) registers through
 * forEachAppWindow so it hears both.
 */

export interface DetachedAnswerWindow {
	win: Window;
	/** Where the dock's host node lives in the answer window. */
	slot: HTMLElement;
}

let detached: DetachedAnswerWindow | null = null;
const subscribers = new Set<() => void>();

export function getDetachedAnswerWindow(): DetachedAnswerWindow | null {
	return detached;
}

export function subscribeDetachedAnswerWindow(callback: () => void): () => void {
	subscribers.add(callback);
	return () => { subscribers.delete(callback); };
}

/** Internal to answer-window.ts (and tests). */
export function setDetachedAnswerWindow(next: DetachedAnswerWindow | null): void {
	if (detached === next) return;
	detached = next;
	for (const callback of [...subscribers]) callback();
}

/**
 * Run `setup` for the main window now and for the answer window whenever one
 * is open. Each setup's cleanup runs when its window goes away or when the
 * returned disposer is called.
 */
export function forEachAppWindow(setup: (win: Window) => void | (() => void)): () => void {
	if (typeof window === "undefined") return () => {};
	const mainCleanup = setup(window);
	let current: Window | null = null;
	let cleanup: void | (() => void);
	const sync = () => {
		const next = detached && !detached.win.closed ? detached.win : null;
		if (next === current) return;
		try { cleanup?.(); } catch { /* the window may already be gone */ }
		cleanup = undefined;
		current = next;
		if (next) cleanup = setup(next);
	};
	sync();
	subscribers.add(sync);
	return () => {
		subscribers.delete(sync);
		try { cleanup?.(); } catch { /* the window may already be gone */ }
		mainCleanup?.();
	};
}

/** The focused element of whichever app window has focus. */
export function focusedElement(): Element | null {
	if (typeof document === "undefined") return null;
	const other = detached && !detached.win.closed ? detached.win.document : null;
	if (other?.hasFocus()) return other.activeElement;
	return document.activeElement;
}

/** The focused element of the document `node` lives in. */
export function activeElementFor(node: Node | null | undefined): Element | null {
	const doc = node?.ownerDocument ?? (typeof document === "undefined" ? null : document);
	return doc?.activeElement ?? null;
}

/** The window `node` lives in (the main window when unknown). */
export function windowFor(node: Node | null | undefined): Window {
	return node?.ownerDocument?.defaultView ?? window;
}
