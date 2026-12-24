/** Just enough DOM (plus Obsidian's HTMLElement helpers) to drive SpatialCanvas under Node. */
type Fn = (e: any) => void;

export class FakeEl {
	tag: string;
	children: FakeEl[] = [];
	parent: FakeEl | null = null;
	classes = new Set<string>();
	style: Record<string, any> & { setProperty(k: string, v: string): void } = { setProperty(k: string, v: string) { (this as any)[k] = v; } } as any;
	dataset: Record<string, string> = {};
	attrs: Record<string, string> = {};
	listeners = new Map<string, Fn[]>();
	text = "";
	clientWidth = 0;
	clientHeight = 0;
	offsetWidth = 200;
	offsetHeight = 100;
	rect = { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 };
	captured: number | null = null;
	disabled = false;
	constructor(tag = "div") { this.tag = tag; }
	get className() { return [...this.classes].join(" "); }
	createDiv(o: any = {}) { return this.createEl("div", o); }
	createSpan(o: any = {}) { return this.createEl("span", o); }
	createEl(tag: string, o: any = {}) {
		const e = new FakeEl(tag);
		if (o.cls) for (const c of String(o.cls).split(/\s+/)) e.classes.add(c);
		if (o.text) e.text = o.text;
		if (o.attr) e.attrs = { ...o.attr };
		e.parent = this; this.children.push(e); return e;
	}
	addClass(c: string) { this.classes.add(c); }
	removeClass(c: string) { this.classes.delete(c); }
	toggleClass(c: string, on: boolean) { on ? this.classes.add(c) : this.classes.delete(c); }
	hasClass(c: string) { return this.classes.has(c); }
	setText(t: string) { this.text = t; }
	empty() { this.children = []; this.text = ""; }
	remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = null; }
	closest(sel: string): FakeEl | null {
		const cls = sel.split(",").map((s) => s.trim()).filter((s) => s.startsWith(".")).map((s) => s.slice(1));
		for (let e: FakeEl | null = this; e; e = e.parent) if (cls.some((c) => e!.classes.has(c))) return e;
		return null;
	}
	addEventListener(t: string, f: Fn) { (this.listeners.get(t) ?? this.listeners.set(t, []).get(t)!).push(f); }
	removeEventListener(t: string, f: Fn) { this.listeners.set(t, (this.listeners.get(t) ?? []).filter((x) => x !== f)); }
	dispatch(t: string, props: any = {}) {
		const ev = { type: t, target: this, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, ...props };
		for (let e: FakeEl | null = this; e; e = e.parent) for (const f of e.listeners.get(t) ?? []) f(ev);
		return ev;
	}
	getBoundingClientRect() { return this.rect; }
	focus() {} setPointerCapture(id: number) { this.captured = id; } releasePointerCapture() { this.captured = null; }
	all(cls: string): FakeEl[] { return [...(this.classes.has(cls) ? [this] : []), ...this.children.flatMap((c) => c.all(cls))]; }
}

export function installDom(): void {
	const g = globalThis as any;
	g.window = { addEventListener() {}, removeEventListener() {}, setTimeout, clearTimeout };
	g.ResizeObserver = class { observe() {} disconnect() {} };
	g.performance = performance;
	g.queued = [] as Array<(t: number) => void>;
	g.requestAnimationFrame = (f: (t: number) => void) => g.queued.push(f);
	g.cancelAnimationFrame = () => { g.queued.length = 0; };
}

/** Run animation frames until the loop settles (16ms apart). */
export function settle(maxFrames = 400): void {
	const g = globalThis as any;
	let t = performance.now();
	for (let i = 0; i < maxFrames && g.queued.length; i++) {
		t += 16;
		const batch = g.queued.splice(0);
		for (const f of batch) f(t);
	}
}
