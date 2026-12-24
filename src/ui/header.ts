import { TFile } from "obsidian";
import type { TFolder } from "obsidian";
import type { SearchHit, VaultStats } from "../data/vaultIndex.ts";
import { classify } from "../util/format.ts";

export interface HeaderHandlers {
	search(query: string): SearchHit[];
	openFile(file: TFile, evt: MouseEvent | KeyboardEvent): void;
	locateFile(file: TFile): void;
	enterFolder(folder: TFolder): void;
}

const SVG_NS = "http://www.w3.org/2000/svg";

/** Original mark: a square aperture inside a frame. Not an official logo. */
function createMark(parent: HTMLElement): void {
	const svg = document.createElementNS(SVG_NS, "svg");
	svg.setAttribute("viewBox", "0 0 24 24");
	svg.setAttribute("class", "lumon-mark");
	for (const [x, y, w, h] of [[2, 2, 20, 20], [7, 7, 10, 10]] as const) {
		const r = document.createElementNS(SVG_NS, "rect");
		r.setAttribute("x", String(x)); r.setAttribute("y", String(y));
		r.setAttribute("width", String(w)); r.setAttribute("height", String(h));
		r.setAttribute("fill", "none"); r.setAttribute("stroke", "currentColor"); r.setAttribute("stroke-width", "1");
		svg.appendChild(r);
	}
	parent.appendChild(svg);
}

export class Header {
	readonly el: HTMLElement;
	private statsEl: HTMLElement;
	private statusEl: HTMLElement;
	private input: HTMLInputElement;
	private panel: HTMLElement;
	private handlers: HeaderHandlers;
	private hits: SearchHit[] = [];
	private active = 0;
	private timer = 0;
	private disposers: Array<() => void> = [];

	constructor(parent: HTMLElement, vaultName: string, handlers: HeaderHandlers) {
		this.handlers = handlers;
		this.el = parent.createEl("header", { cls: "lumon-header" });

		const left = this.el.createDiv({ cls: "lumon-header-left" });
		createMark(left);
		const id = left.createDiv({ cls: "lumon-header-id" });
		id.createDiv({ cls: "lumon-vault-name", text: vaultName, attr: { title: vaultName } });
		id.createDiv({ cls: "lumon-sublabel", text: "ARCHIVAL WORKSTATION · RECORDS DIVISION" });

		const mid = this.el.createDiv({ cls: "lumon-search" });
		mid.createSpan({ cls: "lumon-search-label", text: "QUERY" });
		this.input = mid.createEl("input", { cls: "lumon-search-input", attr: { type: "text", placeholder: "SEARCH RECORDS", spellcheck: "false", "aria-label": "Search records" } });
		this.panel = mid.createDiv({ cls: "lumon-search-panel" });

		const right = this.el.createDiv({ cls: "lumon-header-right" });
		const info = right.createDiv({ cls: "lumon-header-info" });
		this.statusEl = info.createDiv({ cls: "lumon-status" });
		this.statsEl = info.createDiv({ cls: "lumon-stats" });
		const lumen = right.createDiv({ cls: "lumon-lumen", attr: { "aria-hidden": "true" } });
		lumen.createSpan({ cls: "lumon-lumen-text", text: "LUMON" });
		lumen.createSpan({ cls: "lumon-lumen-circles" });

		this.on(this.input, "input", () => {
			window.clearTimeout(this.timer);
			this.timer = window.setTimeout(() => this.runSearch(), 80);
		});
		this.on(this.input, "keydown", (e) => this.onKey(e as KeyboardEvent));
		this.on(this.input, "focus", () => { if (this.input.value) this.runSearch(); });
		this.on(this.input, "blur", () => window.setTimeout(() => this.closePanel(), 150));
	}

	focusSearch(): void {
		this.input.focus();
		this.input.select();
	}

	setStats(s: VaultStats, inView: number, busy: boolean): void {
		this.statsEl.empty();
		const items: Array<[string, string]> = [
			["RECORDS", String(s.records)],
			["NOTES", String(s.notes)],
			["DEPARTMENTS", String(s.folders)],
			["MODIFIED 24H", String(s.modified24h)],
			["IN VIEW", String(inView)],
		];
		for (const [k, v] of items) {
			const cell = this.statsEl.createDiv({ cls: "lumon-stat" });
			cell.createSpan({ cls: "lumon-stat-k", text: k });
			cell.createSpan({ cls: "lumon-stat-v", text: v });
		}
		this.statusEl.setText(busy ? "ARCHIVE STATUS: INDEXING" : "ARCHIVE STATUS: OPERATIONAL");
		this.statusEl.toggleClass("is-busy", busy);
	}

	private runSearch(): void {
		const q = this.input.value.trim();
		this.hits = q ? this.handlers.search(q) : [];
		this.active = 0;
		this.renderPanel(q);
	}

	private renderPanel(q: string): void {
		this.panel.empty();
		if (!q) { this.closePanel(); return; }
		this.panel.addClass("is-open");
		if (!this.hits.length) {
			this.panel.createDiv({ cls: "lumon-search-none", text: "NO MATCHING RECORDS" });
			return;
		}
		this.hits.forEach((h, i) => {
			const item = h.item;
			const isFile = item instanceof TFile;
			const row = this.panel.createDiv({ cls: "lumon-hit" });
			row.toggleClass("is-active", i === this.active);
			row.createSpan({ cls: "lumon-hit-kind", text: isFile ? classify(item.extension) : "DEPT" });
			const txt = row.createDiv({ cls: "lumon-hit-text" });
			txt.createDiv({ cls: "lumon-hit-name", text: isFile ? item.basename : item.name });
			txt.createDiv({ cls: "lumon-hit-path", text: item.parent && !item.parent.isRoot() ? item.parent.path : "/" });
			if (isFile) {
				const loc = row.createEl("button", { cls: "lumon-hit-loc", text: "LOCATE", attr: { title: "Show in the field (Shift+Enter)" } });
				loc.addEventListener("mousedown", (e) => { e.preventDefault(); e.stopPropagation(); this.choose(i, "locate", e); });
			}
			row.addEventListener("mousedown", (e) => { e.preventDefault(); this.choose(i, "open", e); });
			row.addEventListener("mousemove", () => this.setActive(i));
		});
	}

	private setActive(i: number): void {
		this.active = i;
		const rows = Array.from(this.panel.querySelectorAll(".lumon-hit"));
		rows.forEach((r, idx) => r.toggleClass("is-active", idx === i));
		rows[i]?.scrollIntoView({ block: "nearest" });
	}

	private choose(i: number, mode: "open" | "locate", evt: MouseEvent | KeyboardEvent): void {
		const hit = this.hits[i];
		if (!hit) return;
		const item = hit.item;
		this.closePanel();
		if (item instanceof TFile) {
			if (mode === "locate") this.handlers.locateFile(item);
			else this.handlers.openFile(item, evt);
		} else {
			this.handlers.enterFolder(item);
		}
		this.input.value = "";
		this.input.blur();
	}

	private onKey(e: KeyboardEvent): void {
		e.stopPropagation();
		if (e.key === "ArrowDown") { e.preventDefault(); if (this.hits.length) this.setActive((this.active + 1) % this.hits.length); }
		else if (e.key === "ArrowUp") { e.preventDefault(); if (this.hits.length) this.setActive((this.active - 1 + this.hits.length) % this.hits.length); }
		else if (e.key === "Enter") { e.preventDefault(); this.choose(this.active, e.shiftKey ? "locate" : "open", e); }
		else if (e.key === "Escape") { this.input.value = ""; this.closePanel(); this.input.blur(); }
	}

	private closePanel(): void {
		this.panel.removeClass("is-open");
		this.panel.empty();
		this.hits = [];
	}

	private on(t: EventTarget, type: string, fn: (e: Event) => void): void {
		t.addEventListener(type, fn);
		this.disposers.push(() => t.removeEventListener(type, fn));
	}

	destroy(): void {
		window.clearTimeout(this.timer);
		for (const d of this.disposers) d();
		this.disposers = [];
		this.el.remove();
	}
}
