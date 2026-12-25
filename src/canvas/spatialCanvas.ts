/**
 * The spatial field: a transformable world containing records, with cursor-centred zoom,
 * drag-to-pan, and culling (only on-screen records exist in the DOM).
 */
import type { TFile } from "obsidian";
import {
	COLS, DEFAULT_LAYOUT, PER_SECTOR, ROWS, infiniteCells,
} from "./layout.ts";
import type { InfiniteCell, LayoutConfig } from "./layout.ts";
import {
	centerOn, clamp, fitRect, looksLikeTrackpad, screenToWorld, visibleWorldRect, wheelDeltaPx,
	zoomFactorFromWheel,
} from "./viewport.ts";
import type { Size, View } from "./viewport.ts";

export interface CanvasHandlers {
	onOpen(file: TFile, evt: MouseEvent): void;
	onContext(file: TFile, evt: MouseEvent): void;
	describe(file: TFile): Array<[string, string]>;
	onKey?(evt: KeyboardEvent): boolean;
}

export interface CanvasOptions { trackpadPan: boolean; drift: boolean }

const DRAG_THRESHOLD = 4;

export class SpatialCanvas {
	readonly el: HTMLElement;
	private world: HTMLElement;
	private hud: HTMLElement;
	private hudZoom: HTMLElement;
	private hudSector: HTMLElement;
	private tip: HTMLElement;
	private empty: HTMLElement;
	private cfg: LayoutConfig = DEFAULT_LAYOUT;

	private records: TFile[] = [];
	private rendered = new Map<string, { el: HTMLElement; inner: HTMLElement; gx: number; gy: number }>();
	private size: Size = { w: 0, h: 0 };
	private view: View = { x: 0, y: 0, k: 1 };
	private homeK = 1;
	private minK = 0.1;
	private maxK = 4;
	private pristine = true;
	private highlightIndex = -1;
	private highlightTimer = 0;

	// grid hover magnification (screen coordinates relative to .lumon-field)
	private mx = -9999;
	private my = -9999;
	private magRaf = 0;
	private hoverGrid: { gx: number; gy: number } | null = null;

	// animation
	private raf = 0;
	private lastT = 0;
	private anim: null | { mode: "zoom"; kt: number; ax: number; ay: number; wx: number; wy: number }
		| { mode: "move"; target: View } = null;

	// drag
	private drag: null | { id: number; sx: number; sy: number; ox: number; oy: number; moved: boolean } = null;
	private suppressClick = false;

	private disposers: Array<() => void> = [];
	private ro: ResizeObserver;
	private enterTimer = 0;
	private hoverEl: HTMLElement | null = null;

	private handlers: CanvasHandlers;
	private opts: CanvasOptions;

	constructor(parent: HTMLElement, handlers: CanvasHandlers, opts: CanvasOptions) {
		this.handlers = handlers;
		this.opts = opts;
		this.el = parent.createDiv({ cls: "lumon-field", attr: { tabindex: "0" } });
		this.world = this.el.createDiv({ cls: "lumon-world" });
		this.empty = this.el.createDiv({ cls: "lumon-empty" });
		this.hud = this.el.createDiv({ cls: "lumon-hud" });
		this.hudZoom = this.hud.createSpan({ cls: "lumon-hud-zoom" });
		this.hudSector = this.hud.createSpan({ cls: "lumon-hud-sector" });
		const home = this.hud.createEl("button", { cls: "lumon-hud-btn", text: "HOME", attr: { title: "Return to the first 16 records (0)" } });
		this.on(home, "click", () => this.goHome(true));
		this.on(home, "pointerdown", (e) => e.stopPropagation());
		this.hud.createSpan({ cls: "lumon-hud-hint", text: "DRAG TO PAN · SCROLL TO ZOOM" });
		this.tip = this.el.createDiv({ cls: "lumon-tip" });
		for (const c of ["tl", "tr", "bl", "br"]) this.el.createDiv({ cls: `lumon-corner lumon-corner-${c}` });

		this.on(this.el, "wheel", (e) => this.onWheel(e as WheelEvent), { passive: false });
		this.on(this.el, "pointerdown", (e) => this.onPointerDown(e as PointerEvent));
		this.on(this.el, "pointermove", (e) => this.onPointerMove(e as PointerEvent));
		this.on(this.el, "pointerup", (e) => this.endDrag(e as PointerEvent));
		this.on(this.el, "pointercancel", (e) => this.endDrag(e as PointerEvent));
		this.on(this.el, "lostpointercapture", () => this.cleanupDrag());
		this.on(this.el, "click", (e) => this.onClick(e as MouseEvent));
		this.on(this.el, "contextmenu", (e) => this.onContext(e as MouseEvent));
		this.on(this.el, "mouseover", (e) => this.onOver(e as MouseEvent));
		this.on(this.el, "mouseleave", () => { this.hideTip(); this.resetFisheye(); });
		this.on(this.el, "keydown", (e) => this.onKey(e as KeyboardEvent));
		this.on(window, "blur", () => this.cleanupDrag());

		this.ro = new ResizeObserver(() => this.onResize());
		this.ro.observe(this.el);
		this.applyOptions(opts);
	}

	applyOptions(opts: CanvasOptions): void {
		this.opts = opts;
		this.el.toggleClass("is-drifting", opts.drift);
	}

	destroy(): void {
		cancelAnimationFrame(this.raf);
		cancelAnimationFrame(this.magRaf);
		window.clearTimeout(this.enterTimer);
		window.clearTimeout(this.highlightTimer);
		this.ro.disconnect();
		for (const d of this.disposers) d();
		this.disposers = [];
		this.el.remove();
	}

	// ---------------------------------------------------------------- data

	/** Replace the records. `reset` re-fits the home view (navigation); otherwise the view is kept. */
	setRecords(files: TFile[], reset: boolean): void {
		this.records = files;
		this.clearRendered();
		this.recomputeBounds();
		this.empty.setText("");
		this.empty.toggleClass("is-visible", files.length === 0);
		if (reset) {
			this.pristine = true;
			this.anim = null;
			this.highlightIndex = -1;
			if (this.size.w > 0) this.goHome(false);
			this.world.addClass("is-entering");
			window.clearTimeout(this.enterTimer);
			this.enterTimer = window.setTimeout(() => this.world.removeClass("is-entering"), 900);
		}
		this.applyView();
	}

	setEmptyMessage(lines: string[]): void {
		this.empty.empty();
		for (const l of lines) this.empty.createDiv({ text: l });
	}

	/** Pan/zoom to a record and flash it. */
	focusRecord(file: TFile): void {
		const index = this.records.indexOf(file);
		if (index < 0) return;
		const row = Math.floor(index / COLS);
		const col = index % COLS;
		this.pristine = false;
		const k = clamp(this.homeK * 1.6, this.minK, this.maxK);
		this.animateTo(centerOn((col + 0.5) * this.cfg.cellW, (row + 0.5) * this.cfg.cellH, k, this.size));
		this.highlightIndex = index;
		window.clearTimeout(this.highlightTimer);
		this.highlightTimer = window.setTimeout(() => {
			this.highlightIndex = -1;
			for (const entry of this.rendered.values()) entry.el.removeClass("is-located");
		}, 2600);
		for (const entry of this.rendered.values()) {
			if (Number(entry.el.dataset.index) === index) entry.el.addClass("is-located");
		}
	}

	goHome(animated: boolean): void {
		if (this.size.w <= 0) return;
		const home = this.homeView();
		this.pristine = true;
		if (animated) this.animateTo(home);
		else {
			this.anim = null;
			this.view = home;
			this.applyView();
		}
	}

	// ---------------------------------------------------------------- geometry

	/** The first 4×4 grid, fitted to the field. */
	private homeView(): View {
		const r = { left: 0, top: 0, right: COLS * this.cfg.cellW, bottom: ROWS * this.cfg.cellH };
		const v = fitRect(r, this.size, 0, 1.6);
		v.k = Math.max(v.k, 0.35);
		return centerOn((r.left + r.right) / 2, (r.top + r.bottom) / 2, v.k, this.size);
	}

	private recomputeBounds(): void {
		if (this.size.w <= 0) return;
		const home = this.homeView();
		this.homeK = home.k;
		this.minK = this.homeK * 0.25;
		this.maxK = this.homeK * 4;
	}

	private onResize(): void {
		const w = this.el.clientWidth;
		const h = this.el.clientHeight;
		if (w === this.size.w && h === this.size.h) return;
		const first = this.size.w <= 0;
		this.size = { w, h };
		if (w <= 0 || h <= 0) return;
		this.recomputeBounds();
		if (first || this.pristine) {
			this.view = this.homeView();
			this.anim = null;
		}
		this.applyView();
	}

	// ---------------------------------------------------------------- view application / animation

	private applyView(): void {
		if (this.size.w <= 0) return;
		this.world.style.transform = `translate(${this.view.x}px, ${this.view.y}px) scale(${this.view.k})`;
		const ratio = this.view.k / this.homeK;
		this.el.dataset.lod = ratio < 0.3 ? "far" : ratio < 0.65 ? "mid" : ratio > 1.8 ? "near" : "normal";
		this.hudZoom.setText(`ZOOM ${Math.round(ratio * 100)}%`);
		this.renderVisible();
		this.hoverGrid = null;
		this.updateFisheye();
	}

	private startLoop(): void {
		if (this.raf) return;
		this.lastT = performance.now();
		this.raf = requestAnimationFrame(this.tick);
	}

	private tick = (t: number): void => {
		this.raf = 0;
		const dt = Math.min(64, t - this.lastT);
		this.lastT = t;
		const a = 1 - Math.pow(2, -dt / 55); // half-life ≈ 55 ms: smooth but restrained
		const anim = this.anim;
		if (!anim) return;
		if (anim.mode === "zoom") {
			let lk = Math.log(this.view.k);
			const lt = Math.log(anim.kt);
			lk += (lt - lk) * a;
			const done = Math.abs(lt - lk) < 0.0008;
			const k = done ? anim.kt : Math.exp(lk);
			// Re-derive the offset from the anchor every frame so the cursor's target never drifts.
			this.view = { k, x: anim.ax - anim.wx * k, y: anim.ay - anim.wy * k };
			if (done) this.anim = null;
		} else {
			const tg = anim.target;
			const lk = Math.log(this.view.k);
			const nk = Math.exp(lk + (Math.log(tg.k) - lk) * a);
			const nx = this.view.x + (tg.x - this.view.x) * a;
			const ny = this.view.y + (tg.y - this.view.y) * a;
			const done = Math.abs(tg.x - nx) < 0.4 && Math.abs(tg.y - ny) < 0.4 && Math.abs(Math.log(tg.k / nk)) < 0.0008;
			this.view = done ? tg : { k: nk, x: nx, y: ny };
			if (done) this.anim = null;
		}
		this.applyView();
		if (this.anim) this.raf = requestAnimationFrame(this.tick);
	};

	private animateTo(target: View): void {
		this.anim = { mode: "move", target: { ...target, k: clamp(target.k, this.minK, this.maxK) } };
		this.startLoop();
	}

	// ---------------------------------------------------------------- input

	private onWheel(e: WheelEvent): void {
		e.preventDefault();
		if (this.size.w <= 0) return;
		this.hideTip();
		const rect = this.el.getBoundingClientRect();
		const cx = e.clientX - rect.left;
		const cy = e.clientY - rect.top;
		const dx = wheelDeltaPx(e.deltaX, e.deltaMode, this.size.w);
		const dy = wheelDeltaPx(e.deltaY, e.deltaMode, this.size.h);

		if (this.opts.trackpadPan && looksLikeTrackpad(e)) {
			// Two-finger scroll: pan.
			this.pristine = false;
			this.anim = null;
			this.view = { ...this.view, x: this.view.x - dx, y: this.view.y - dy };
			this.applyView();
			return;
		}
		this.pristine = false;
		const factor = zoomFactorFromWheel(dy, e.ctrlKey);
		const prevTarget = this.anim && this.anim.mode === "zoom" ? this.anim.kt : this.view.k;
		const kt = clamp(prevTarget * factor, this.minK, this.maxK);
		// World point currently under the cursor stays under the cursor.
		const w = screenToWorld(this.view, cx, cy);
		this.anim = { mode: "zoom", kt, ax: cx, ay: cy, wx: w.x, wy: w.y };
		this.startLoop();
	}

	private onPointerDown(e: PointerEvent): void {
		if (e.button !== 0 && e.button !== 1) return;
		if ((e.target as HTMLElement).closest(".lumon-hud")) return;
		this.drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, ox: this.view.x, oy: this.view.y, moved: false };
		this.el.focus({ preventScroll: true });
		if (e.button === 1) e.preventDefault();
	}

	private onPointerMove(e: PointerEvent): void {
		const rect = this.el.getBoundingClientRect();
		this.mx = e.clientX - rect.left;
		this.my = e.clientY - rect.top;
		if (!this.magRaf) {
			this.magRaf = requestAnimationFrame(() => {
				this.magRaf = 0;
				this.updateFisheye();
			});
		}

		const d = this.drag;
		if (!d || e.pointerId !== d.id) return;
		const dx = e.clientX - d.sx;
		const dy = e.clientY - d.sy;
		if (!d.moved) {
			if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
			d.moved = true;
			this.anim = null;
			this.pristine = false;
			this.hideTip();
			this.el.addClass("is-grabbing");
			// Capture only once a drag has begun, so plain clicks still reach their record.
			try { this.el.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
		}
		this.view = { ...this.view, x: d.ox + dx, y: d.oy + dy };
		this.applyView();
	}

	private endDrag(e: PointerEvent): void {
		const d = this.drag;
		if (!d || e.pointerId !== d.id) return;
		if (d.moved) {
			this.suppressClick = true;
			window.setTimeout(() => { this.suppressClick = false; }, 0);
			try { this.el.releasePointerCapture(e.pointerId); } catch { /* not captured */ }
		}
		this.cleanupDrag();
	}

	private cleanupDrag(): void {
		this.drag = null;
		this.el.removeClass("is-grabbing");
	}

	private recFromEvent(e: Event): { el: HTMLElement; file: TFile } | null {
		const el = (e.target as HTMLElement | null)?.closest?.(".lumon-rec") as HTMLElement | null;
		if (!el) return null;
		const file = this.records[Number(el.dataset.index)];
		return file ? { el, file } : null;
	}

	private onClick(e: MouseEvent): void {
		if (this.suppressClick) return;
		const r = this.recFromEvent(e);
		if (r) this.handlers.onOpen(r.file, e);
	}

	private onContext(e: MouseEvent): void {
		const r = this.recFromEvent(e);
		if (!r) return;
		e.preventDefault();
		this.hideTip();
		this.handlers.onContext(r.file, e);
	}

	private onKey(e: KeyboardEvent): void {
		if (e.metaKey || e.ctrlKey || e.altKey) return;
		if ((e.target as HTMLElement).closest("input, textarea")) return;
		if (this.handlers.onKey?.(e)) return;
		const step = Math.min(this.size.w, this.size.h) * 0.2;
		let handled = true;
		const cx = this.size.w / 2;
		const cy = this.size.h / 2;
		const zoomBy = (f: number): void => {
			const kt = clamp((this.anim && this.anim.mode === "zoom" ? this.anim.kt : this.view.k) * f, this.minK, this.maxK);
			const w = screenToWorld(this.view, cx, cy);
			this.anim = { mode: "zoom", kt, ax: cx, ay: cy, wx: w.x, wy: w.y };
			this.pristine = false;
			this.startLoop();
		};
		const nudge = (dx: number, dy: number): void => {
			this.pristine = false;
			const base = this.anim && this.anim.mode === "move" ? this.anim.target : this.view;
			this.animateTo({ k: base.k, x: base.x + dx, y: base.y + dy });
		};
		switch (e.key) {
			case "ArrowLeft": nudge(step, 0); break;
			case "ArrowRight": nudge(-step, 0); break;
			case "ArrowUp": nudge(0, step); break;
			case "ArrowDown": nudge(0, -step); break;
			case "+": case "=": zoomBy(1.35); break;
			case "-": case "_": zoomBy(1 / 1.35); break;
			case "0": case "Home": this.goHome(true); break;
			default: handled = false;
		}
		if (handled) e.preventDefault();
	}

	// ---------------------------------------------------------------- tooltip

	private onOver(e: MouseEvent): void {
		if (this.drag?.moved) return;
		const r = this.recFromEvent(e);
		if (!r) {
			if (this.hoverEl) this.hideTip();
			return;
		}
		if (r.el === this.hoverEl) return;
		this.hoverEl = r.el;
		this.tip.empty();
		this.tip.createDiv({ cls: "lumon-tip-title", text: r.file.basename });
		for (const [k, v] of this.handlers.describe(r.file)) {
			const row = this.tip.createDiv({ cls: "lumon-tip-row" });
			row.createSpan({ cls: "lumon-tip-k", text: k });
			row.createSpan({ cls: "lumon-tip-v", text: v });
		}
		const fr = this.el.getBoundingClientRect();
		const rr = r.el.getBoundingClientRect();
		this.tip.addClass("is-visible");
		const tw = this.tip.offsetWidth;
		const th = this.tip.offsetHeight;
		let left = rr.left - fr.left + rr.width / 2 - tw / 2;
		let top = rr.bottom - fr.top + 6;
		if (top + th > fr.height - 8) top = rr.top - fr.top - th - 6;
		left = clamp(left, 8, Math.max(8, fr.width - tw - 8));
		top = clamp(top, 8, Math.max(8, fr.height - th - 8));
		this.tip.style.left = `${left}px`;
		this.tip.style.top = `${top}px`;
	}

	private hideTip(): void {
		this.hoverEl = null;
		this.tip.removeClass("is-visible");
	}

	// ---------------------------------------------------------------- rendering (infinite culled)

	private clearRendered(): void {
		for (const entry of this.rendered.values()) entry.el.remove();
		this.rendered.clear();
		this.hideTip();
	}

	private renderVisible(): void {
		const total = this.records.length;
		if (!total) return;
		const rect = visibleWorldRect(this.view, this.size, 0);
		const cells = infiniteCells(total, this.cfg, rect);
		const want = new Map<string, InfiniteCell>();
		for (const c of cells) want.set(c.key, c);

		for (const [k, entry] of this.rendered) {
			if (!want.has(k)) {
				if (entry.el === this.hoverEl) this.hideTip();
				entry.el.remove();
				this.rendered.delete(k);
			}
		}
		for (const [k, cell] of want) {
			if (!this.rendered.has(k)) this.rendered.set(k, this.createRecord(cell));
		}
		this.hudSector.setText(`${total} RECORD${total === 1 ? "" : "S"} · INFINITE FIELD`);
	}

	private createRecord(cell: InfiniteCell): { el: HTMLElement; inner: HTMLElement; gx: number; gy: number } {
		const i = cell.index;
		const file = this.records[i]!;
		const el = this.world.createDiv({ cls: "lumon-rec" });
		el.dataset.index = String(i);
		el.style.left = `${cell.x}px`;
		el.style.top = `${cell.y}px`;
		el.style.width = `${cell.w}px`;
		el.style.height = `${cell.h}px`;
		el.style.setProperty("--i", String(i % PER_SECTOR));
		el.style.setProperty("--dr", String(((i * 37) % 11) / 11));
		const inner = el.createDiv({ cls: "lumon-rec-inner" });
		const nameEl = inner.createDiv({ cls: "lumon-rec-name", text: file.basename });
		const len = file.basename.length;
		if (len > 42) nameEl.setCssStyles({ fontSize: "13px" });
		else if (len > 28) nameEl.setCssStyles({ fontSize: "15px" });
		else if (len > 18) nameEl.setCssStyles({ fontSize: "18px" });
		if (i === this.highlightIndex) el.addClass("is-located");
		return { el, inner, gx: cell.gx, gy: cell.gy };
	}

	private updateFisheye(): void {
		if (this.mx < -5000 || this.my < -5000) return;
		const w = screenToWorld(this.view, this.mx, this.my);
		const hgx = Math.floor(w.x / this.cfg.cellW);
		const hgy = Math.floor(w.y / this.cfg.cellH);
		if (this.hoverGrid && this.hoverGrid.gx === hgx && this.hoverGrid.gy === hgy) return;
		this.hoverGrid = { gx: hgx, gy: hgy };

		for (const entry of this.rendered.values()) {
			const dx = Math.abs(entry.gx - hgx);
			const dy = Math.abs(entry.gy - hgy);
			let s = 1;
			let z = "";
			if (dx === 0 && dy === 0) { s = 1.5; z = "3"; }
			else if (dx + dy === 1) { s = 1.22; z = "2"; }
			else if (dx === 1 && dy === 1) { s = 1.08; z = "1"; }
			entry.el.style.transform = s === 1 ? "" : `scale(${s})`;
			entry.el.style.zIndex = z;
			entry.el.toggleClass("is-near", s === 1.5);
		}
	}

	private resetFisheye(): void {
		this.mx = -9999;
		this.my = -9999;
		this.hoverGrid = null;
		for (const entry of this.rendered.values()) {
			entry.el.setCssStyles({ transform: "", zIndex: "" });
			entry.el.removeClass("is-near");
		}
	}

	// ---------------------------------------------------------------- plumbing

	private on(target: EventTarget, type: string, fn: (e: Event) => void, opts?: AddEventListenerOptions): void {
		target.addEventListener(type, fn, opts);
		this.disposers.push(() => target.removeEventListener(type, fn, opts));
	}

	/** For tests / diagnostics. */
	getView(): View { return { ...this.view }; }
	getRenderedCount(): number { return this.rendered.size; }
}
