/**
 * Archive layout. Records are grouped into 4×4 "sectors" (16 records each). Sectors are
 * arranged in a roughly square super-grid, so large folders extend in both directions and
 * can be explored by panning/zooming rather than paging.
 */
import type { Rect } from "./viewport.ts";

export const COLS = 4;
export const ROWS = 4;
export const PER_SECTOR = COLS * ROWS;

export interface LayoutConfig {
	cellW: number;
	cellH: number;
	/** Empty space between sectors (also hosts the sector label). */
	gap: number;
}

export const DEFAULT_LAYOUT: LayoutConfig = { cellW: 320, cellH: 180, gap: 200 };

export interface Slot { index: number; sector: number; x: number; y: number; w: number; h: number }

export function sectorCount(n: number): number {
	return Math.max(1, Math.ceil(n / PER_SECTOR));
}

export function sectorsWide(sectors: number): number {
	return Math.max(1, Math.ceil(Math.sqrt(sectors)));
}

export function sectorRect(s: number, sectors: number, cfg: LayoutConfig): Rect {
	const sw = sectorsWide(sectors);
	const w = COLS * cfg.cellW;
	const h = ROWS * cfg.cellH;
	const left = (s % sw) * (w + cfg.gap);
	const top = Math.floor(s / sw) * (h + cfg.gap);
	return { left, top, right: left + w, bottom: top + h };
}

export function slotFor(index: number, total: number, cfg: LayoutConfig): Slot {
	const sector = Math.floor(index / PER_SECTOR);
	const within = index % PER_SECTOR;
	const r = sectorRect(sector, sectorCount(total), cfg);
	return {
		index,
		sector,
		x: r.left + (within % COLS) * cfg.cellW,
		y: r.top + Math.floor(within / COLS) * cfg.cellH,
		w: cfg.cellW,
		h: cfg.cellH,
	};
}

/** World bounds of everything (all sectors). */
export function layoutBounds(total: number, cfg: LayoutConfig): Rect {
	const s = sectorCount(total);
	const sw = sectorsWide(s);
	const sh = Math.ceil(s / sw);
	const w = COLS * cfg.cellW;
	const h = ROWS * cfg.cellH;
	return { left: 0, top: 0, right: sw * w + (sw - 1) * cfg.gap, bottom: sh * h + (sh - 1) * cfg.gap };
}

function intersects(a: Rect, b: Rect): boolean {
	return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

export function visibleSectors(total: number, cfg: LayoutConfig, view: Rect): number[] {
	const s = sectorCount(total);
	const out: number[] = [];
	for (let i = 0; i < s; i++) if (intersects(sectorRect(i, s, cfg), view)) out.push(i);
	return out;
}

/** Indices of records whose cells intersect the world rect. */
export function visibleIndices(total: number, cfg: LayoutConfig, view: Rect): number[] {
	const out: number[] = [];
	for (const s of visibleSectors(total, cfg, view)) {
		const first = s * PER_SECTOR;
		const last = Math.min(total, first + PER_SECTOR);
		for (let i = first; i < last; i++) {
			const slot = slotFor(i, total, cfg);
			if (slot.x < view.right && slot.x + slot.w > view.left && slot.y < view.bottom && slot.y + slot.h > view.top) out.push(i);
		}
	}
	return out;
}

export interface InfiniteCell {
	key: string;
	gx: number;
	gy: number;
	index: number;
	x: number;
	y: number;
	w: number;
	h: number;
}

/** Infinite 2D tiling of `total` records in a 4-column repeating grid. */
export function infiniteCells(total: number, cfg: LayoutConfig, view: Rect): InfiniteCell[] {
	if (total <= 0) return [];
	const rows = Math.max(ROWS, Math.ceil(total / COLS));
	const gx0 = Math.floor(view.left / cfg.cellW);
	const gx1 = Math.ceil(view.right / cfg.cellW) - 1;
	const gy0 = Math.floor(view.top / cfg.cellH);
	const gy1 = Math.ceil(view.bottom / cfg.cellH) - 1;
	const out: InfiniteCell[] = [];
	for (let gy = gy0; gy <= gy1; gy++) {
		const wy = ((gy % rows) + rows) % rows;
		for (let gx = gx0; gx <= gx1; gx++) {
			const wx = ((gx % COLS) + COLS) % COLS;
			const index = (wy * COLS + wx) % total;
			out.push({
				key: `${gx},${gy}`,
				gx,
				gy,
				index,
				x: gx * cfg.cellW,
				y: gy * cfg.cellH,
				w: cfg.cellW,
				h: cfg.cellH,
			});
		}
	}
	return out;
}
