import type { TFolder } from "obsidian";
import type { FolderSummary } from "../data/vaultIndex.ts";

export interface FooterHandlers {
	navigate(folder: TFolder): void;
	context(folder: TFolder, evt: MouseEvent): void;
}

export interface BinData { folder: TFolder; summary: FolderSummary }

const TEMPERS: Array<[string, string]> = [
	["WO", "var(--lm-wo)"],
	["FC", "var(--lm-fc)"],
	["DR", "var(--lm-dr)"],
	["MA", "var(--lm-ma)"],
];

/** Breadcrumb + department bins (first bin is BACK unless at root). */
export class Footer {
	readonly el: HTMLElement;
	private crumbs: HTMLElement;
	private strip: HTMLElement;
	private animHost: HTMLElement;
	private handlers: FooterHandlers;
	private disposers: Array<() => void> = [];
	private openTimer = 0;

	constructor(parent: HTMLElement, handlers: FooterHandlers) {
		this.handlers = handlers;
		this.el = parent.createEl("footer", { cls: "lumon-footer" });
		this.animHost = this.el.createDiv({ cls: "lumon-bin-anim-host" });
		const row = this.el.createDiv({ cls: "lumon-bins-row" });
		const prevBtn = row.createEl("button", { cls: "lumon-bins-nav", text: "‹", attr: { title: "Scroll folders left" } });
		this.strip = row.createDiv({ cls: "lumon-bins" });
		const nextBtn = row.createEl("button", { cls: "lumon-bins-nav", text: "›", attr: { title: "Scroll folders right" } });
		this.crumbs = this.el.createDiv({ cls: "lumon-crumbs" });

		const scrollBy = (dx: number): void => {
			this.strip.scrollBy({ left: dx, behavior: "smooth" });
		};
		prevBtn.addEventListener("click", () => scrollBy(-240));
		nextBtn.addEventListener("click", () => scrollBy(240));

		// Wheel anywhere on the footer scrolls the folder strip horizontally.
		const onWheel = (e: Event): void => {
			const w = e as WheelEvent;
			if (this.strip.scrollWidth <= this.strip.clientWidth) return;
			let d = Math.abs(w.deltaX) > Math.abs(w.deltaY) ? w.deltaX : w.deltaY;
			if (w.deltaMode === 1) d *= 28;
			else if (w.deltaMode === 2) d *= this.strip.clientWidth * 0.8;
			else d *= 1.5;
			this.strip.scrollLeft += d;
			w.preventDefault();
		};
		this.el.addEventListener("wheel", onWheel, { passive: false });
		this.disposers.push(() => this.el.removeEventListener("wheel", onWheel));
	}

	private buildBin(
		label: string,
		code: string,
		pct: number,
		pctLabel: string,
		cls: string,
		title: string,
		target: TFolder,
		withContext: boolean,
	): void {
		const bin = this.strip.createEl("button", { cls: `lumon-bin ${cls}`, attr: { title } });
		const box = bin.createDiv({ cls: "lumon-bin-box" });
		box.createSpan({ cls: "lumon-bin-no", text: code });
		box.createSpan({ cls: "lumon-bin-name", text: label });

		const prog = bin.createDiv({ cls: "lumon-bin-prog" });
		prog.createDiv({ cls: "lumon-bin-fill" }).style.width = `${pct}%`;
		prog.createSpan({ cls: "lumon-bin-pct", text: pctLabel });

		bin.addEventListener("click", () => {
			window.clearTimeout(this.openTimer);
			this.playBinOpen(bin, box, code, pct);
			this.openTimer = window.setTimeout(() => {
				this.animHost.empty();
				this.handlers.navigate(target);
			}, 440);
		});
		if (withContext) {
			bin.addEventListener("contextmenu", (e) => { e.preventDefault(); this.handlers.context(target, e); });
		}
	}

	private playBinOpen(bin: HTMLElement, box: HTMLElement, code: string, pct: number): void {
		this.animHost.empty();
		const fr = this.el.getBoundingClientRect();
		const br = box.getBoundingClientRect();
		const wrap = this.animHost.createDiv({ cls: "lumon-bin-anim" });
		wrap.style.left = `${br.left - fr.left}px`;
		wrap.style.top = `${br.top - fr.top}px`;
		wrap.style.width = `${br.width}px`;

		wrap.createDiv({ cls: "lumon-flap left" });
		wrap.createDiv({ cls: "lumon-flap right" });

		const panel = wrap.createDiv({ cls: "lumon-bin-panel" });
		panel.createDiv({ cls: "lumon-bin-panel-head", text: code });
		TEMPERS.forEach(([t, color], idx) => {
			const row = panel.createDiv({ cls: "lumon-temper-row" });
			row.createSpan({ cls: "lumon-temper-k", text: t }).style.color = color;
			const track = row.createDiv({ cls: "lumon-temper-bar" });
			track.style.borderColor = color;
			const fill = track.createDiv({ cls: "lumon-temper-fill" });
			fill.style.backgroundColor = color;
			const w = Math.min(100, Math.max(12, ((pct + idx * 17) % 85) + 15));
			fill.style.width = `${pct === 0 ? 0 : w}%`;
		});

		void wrap.offsetWidth;
		wrap.addClass("is-open");
		void bin;
	}

	render(trail: TFolder[], vaultName: string, bins: BinData[], currentSummary: FolderSummary): void {
		window.clearTimeout(this.openTimer);
		this.animHost.empty();
		const parent = trail.length > 1 ? trail[trail.length - 2]! : null;

		const prevScroll = this.strip.scrollLeft;
		this.strip.empty();

		if (parent) {
			const backLabel = parent.isRoot() ? vaultName : parent.name;
			this.buildBin(
				"BACK",
				"←",
				100,
				backLabel,
				"lumon-bin-back",
				`Back to ${parent.isRoot() ? "/" : parent.path}`,
				parent,
				false,
			);
		}

		if (!bins.length && !parent) {
			this.strip.createDiv({ cls: "lumon-bins-none", text: "NO DEPARTMENTS IN THIS VAULT" });
		} else {
			const max = Math.max(1, ...bins.map((b) => b.summary.files));
			bins.forEach((b, i) => {
				const { folder, summary } = b;
				const empty = summary.files === 0 && summary.folders === 0;
				const kind = empty ? "is-empty" : summary.folders > 0 ? "has-depts" : "has-files";
				const pct = summary.files === 0 ? 0 : Math.round((summary.files / max) * 100);
				const parts: string[] = [];
				if (empty) parts.push("0% · EMPTY");
				else {
					parts.push(`${pct}%`);
					if (summary.files) parts.push(`${summary.files} REC`);
					if (summary.folders) parts.push(`${summary.folders} DEPT`);
				}
				this.buildBin(
					folder.name,
					String(i + 1).padStart(2, "0"),
					pct,
					parts.join(" · "),
					kind,
					folder.path,
					folder,
					true,
				);
			});
		}
		this.strip.scrollLeft = prevScroll;

		// bottom .code bar: breadcrumb + counts
		this.crumbs.empty();
		const path = this.crumbs.createDiv({ cls: "lumon-crumb-path", attr: { "aria-label": "Breadcrumb" } });
		trail.forEach((f, i) => {
			if (i > 0) path.createSpan({ cls: "lumon-crumb-sep", text: ":" });
			const label = f.isRoot() ? vaultName : f.name;
			const last = i === trail.length - 1;
			const c = path.createEl(last ? "span" : "button", {
				cls: `lumon-crumb${last ? " is-current" : ""}`,
				text: label,
				attr: { title: f.isRoot() ? "/" : f.path },
			});
			if (!last) c.addEventListener("click", () => this.handlers.navigate(f));
		});
		this.crumbs.createDiv({ cls: "lumon-crumb-count", text: `${currentSummary.files} REC · ${currentSummary.folders} DEPT` });
	}

	destroy(): void {
		window.clearTimeout(this.openTimer);
		for (const d of this.disposers) d();
		this.disposers = [];
		this.el.remove();
	}
}
