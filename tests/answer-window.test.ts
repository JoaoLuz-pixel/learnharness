import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, describe, it } from "node:test";

/** Detached answer window (fork, 2026-12-29): the renderer side. */

type Listener = (event?: unknown) => void;
class FakeWindow {
	listeners = new Map<string, Set<Listener>>();
	closed = false;
	focused = 0;
	constructor(public document: Document) {}
	addEventListener(type: string, listener: Listener) {
		if (!this.listeners.has(type)) this.listeners.set(type, new Set());
		this.listeners.get(type)!.add(listener);
	}
	removeEventListener(type: string, listener: Listener) { this.listeners.get(type)?.delete(listener); }
	emit(type: string) { for (const listener of [...(this.listeners.get(type) ?? [])]) listener({ type, preventDefault() {} }); }
	count(type: string) { return this.listeners.get(type)?.size ?? 0; }
	focus() { this.focused++; }
	close() { if (this.closed) return; this.closed = true; this.emit("pagehide"); }
}

const g = globalThis as unknown as { window?: unknown; document?: unknown };
let main: FakeWindow & { lh?: unknown; open?: (url: string, name: string) => FakeWindow | null };
let child: FakeWindow;
let opened: Array<[string, string]>;
let bridge: { zones: unknown[]; hover?: (on: boolean) => void; dock?: () => void; closed?: () => void; offs: number };

async function fresh() {
	// Module state is per import: re-import with a cache-busting query.
	const stamp = `?t=${Math.random()}`;
	const windows = await import(`../components/app-windows.ts${stamp}`) as typeof import("../components/app-windows.ts");
	return windows;
}

beforeEach(() => {
	const mainDom = parseHTML("<html class='dark' data-theme='x'><head><style>.a{color:red}</style><link rel='stylesheet' href='/_next/static/app.css'></head><body class='bg-background'></body></html>");
	const childDom = parseHTML("<html><head></head><body></body></html>");
	main = new FakeWindow(mainDom.document as unknown as Document);
	child = new FakeWindow(childDom.document as unknown as Document);
	opened = [];
	bridge = { zones: [], offs: 0 };
	main.lh = {
		answerWindow: {
			setDropZone: (rect: unknown) => { bridge.zones.push(rect); },
			onHover: (cb: (on: boolean) => void) => { bridge.hover = cb; return () => { bridge.offs++; }; },
			onDock: (cb: () => void) => { bridge.dock = cb; return () => { bridge.offs++; }; },
			onClosed: (cb: () => void) => { bridge.closed = cb; return () => { bridge.offs++; }; },
		},
	};
	main.open = (url: string, name: string) => { opened.push([url, name]); return child; };
	g.window = main;
	g.document = main.document;
});
afterEach(() => { delete g.window; delete g.document; });

describe("forEachAppWindow", () => {
	it("sets up the main window, then the answer window while it is open, and cleans each up", async () => {
		const { forEachAppWindow, setDetachedAnswerWindow } = await fresh();
		const seen: string[] = [];
		const off = forEachAppWindow((win) => {
			const name = win === (main as unknown) ? "main" : "child";
			seen.push(`+${name}`);
			return () => seen.push(`-${name}`);
		});
		assert.deepEqual(seen, ["+main"]);
		setDetachedAnswerWindow({ win: child as unknown as Window, slot: child.document.body as HTMLElement });
		assert.deepEqual(seen, ["+main", "+child"]);
		setDetachedAnswerWindow(null);
		assert.deepEqual(seen, ["+main", "+child", "-child"]);
		setDetachedAnswerWindow({ win: child as unknown as Window, slot: child.document.body as HTMLElement });
		off();
		assert.deepEqual(seen, ["+main", "+child", "-child", "+child", "-child", "-main"]);
	});
});

describe("detach and reattach", () => {
	async function load() {
		const stamp = `?t=${Math.random()}`;
		// answer-window imports app-windows; both must share one module instance.
		const windows = await import(`../components/app-windows.ts`) as typeof import("../components/app-windows.ts");
		windows.setDetachedAnswerWindow(null);
		const answer = await import(`../components/answer-window.ts${stamp}`) as typeof import("../components/answer-window.ts");
		return { windows, answer };
	}
	function mountDock(answer: typeof import("../components/answer-window.ts"), owned = true) {
		const doc = main.document;
		const slot = doc.createElement("div");
		doc.body.append(slot);
		const host = doc.createElement("div");
		const field = doc.createElement("div");
		field.setAttribute("contenteditable", "true");
		host.append(field);
		const off = answer.registerDockHost(host as HTMLElement, slot as HTMLElement);
		answer.setAnswerOwned(owned);
		return { slot, host, field, off };
	}

	it("only the desktop bridge offers the control", async () => {
		const { answer } = await load();
		assert.equal(answer.canDetachAnswer(), true);
		delete main.lh;
		assert.equal(answer.canDetachAnswer(), false);
		assert.equal(answer.detachAnswer(), false);
		assert.deepEqual(opened, []);
	});

	it("moves the same host node into the answer window and back, without recreating it", async () => {
		const { answer, windows } = await load();
		const { slot, host } = mountDock(answer);
		assert.ok(host.parentNode === slot);
		assert.equal(answer.detachAnswer(), true);
		assert.deepEqual(opened, [["about:blank", answer.ANSWER_WINDOW_NAME]]);
		const detached = windows.getDetachedAnswerWindow();
		assert.ok(detached);
		assert.ok(host.parentNode === detached.slot, "the host lives in the answer window's slot");
		assert.equal(child.document.title, answer.ANSWER_WINDOW_TITLE);
		answer.reattachAnswer();
		assert.ok(host.parentNode === slot, "the same host node is back in the main window");
		assert.ok(windows.getDetachedAnswerWindow() === null);
		assert.equal(child.closed, true);
		assert.equal(bridge.offs, 3, "hover, dock and closed subscriptions are released");
		assert.deepEqual(bridge.zones.at(-1), null);
	});

	it("a second detach only focuses the open window", async () => {
		const { answer } = await load();
		mountDock(answer);
		answer.detachAnswer();
		const before = child.focused;
		answer.detachAnswer();
		assert.equal(opened.length, 1);
		assert.equal(child.focused, before + 1);
		answer.reattachAnswer();
	});

	it("closing the window (pagehide), main's closed notice and a drop on the spot all reattach", async () => {
		const { answer, windows } = await load();
		const { slot, host } = mountDock(answer);
		answer.detachAnswer();
		child.close();
		assert.ok(host.parentNode === slot);
		assert.ok(windows.getDetachedAnswerWindow() === null);

		child.closed = false;
		answer.detachAnswer();
		bridge.closed!();
		assert.ok(host.parentNode === slot);

		child.closed = false;
		answer.detachAnswer();
		bridge.dock!();
		assert.ok(host.parentNode === slot);
		assert.equal(child.closed, true);
	});

	it("drag hover is published while detached and cleared on reattach", async () => {
		const { answer } = await load();
		mountDock(answer);
		answer.detachAnswer();
		let changes = 0;
		const off = answer.subscribeAnswerDropHover(() => changes++);
		bridge.hover!(true);
		assert.equal(answer.getAnswerDropHover(), true);
		answer.reattachAnswer();
		assert.equal(answer.getAnswerDropHover(), false);
		assert.equal(changes, 2);
		off();
	});

	it("a session switch while detached hands the window to the next dock", async () => {
		const { answer, windows } = await load();
		const first = mountDock(answer);
		answer.detachAnswer();
		const detachedSlot = windows.getDetachedAnswerWindow()!.slot;
		first.off();
		assert.ok(first.host.parentNode === null, "the old dock leaves the window");
		const second = mountDock(answer);
		assert.ok(second.host.parentNode === detachedSlot, "the new session's dock appears in the open window");
		answer.reattachAnswer();
		assert.ok(second.host.parentNode === second.slot);
	});

	it("between questions the chat box stays in the main window and the window waits for the next question", async () => {
		const { answer, windows } = await load();
		const { slot, host } = mountDock(answer);
		answer.detachAnswer();
		const open = windows.getDetachedAnswerWindow()!;
		const empty = () => open.slot.parentNode!.querySelector("[data-answer-window-empty]")!;
		assert.ok(host.parentNode === open.slot);

		answer.setAnswerOwned(false); // the question was answered: the chat box shows
		assert.ok(host.parentNode === slot, "the chat box is back in the main window");
		assert.ok(windows.getDetachedAnswerWindow() === open, "the answer window stays open");
		assert.equal(empty().textContent, answer.WAITING_MESSAGE);

		answer.setAnswerOwned(true); // the next question arrives
		assert.ok(host.parentNode === open.slot, "the next answer box appears in the window");
		answer.reattachAnswer();
	});

	it("with no session open the window says so", async () => {
		const { answer, windows } = await load();
		const dock = mountDock(answer);
		answer.detachAnswer();
		const open = windows.getDetachedAnswerWindow()!;
		dock.off();
		const empty = open.slot.parentNode!.querySelector("[data-answer-window-empty]")!;
		assert.equal(empty.textContent, answer.NO_SESSION_MESSAGE);
		answer.reattachAnswer();
	});
});

describe("prepareAnswerDocument", () => {
	it("copies styles and theme attributes, and creates nodes from the main document", async () => {
		const { prepareAnswerDocument } = await import("../components/answer-window.ts");
		const mainDoc = main.document;
		const childDoc = child.document;
		const { slot, dispose } = prepareAnswerDocument(mainDoc, childDoc);
		assert.ok(childDoc.head.querySelector("style"), "inline styles are copied");
		assert.ok(childDoc.head.querySelector("link[rel='stylesheet']"), "stylesheets are copied");
		assert.equal(childDoc.documentElement.getAttribute("class"), "dark");
		assert.equal(childDoc.documentElement.getAttribute("data-theme"), "x");
		assert.equal(childDoc.body.getAttribute("class"), "bg-background");
		assert.ok(childDoc.body.contains(slot), "the slot is in the answer window");
		const made = childDoc.createElement("div");
		assert.ok(made.ownerDocument === mainDoc, "elements come from the main document's realm");
		dispose();
	});
});
