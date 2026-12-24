/** Pure viewport maths. A View maps world → screen: screen = world * k + (x, y). */

export interface View { x: number; y: number; k: number }
export interface Size { w: number; h: number }
export interface Rect { left: number; top: number; right: number; bottom: number }

export function clamp(v: number, lo: number, hi: number): number {
	return Math.min(hi, Math.max(lo, v));
}

/** Zoom to `newK` keeping the world point under screen (cx, cy) fixed. */
export function zoomAt(view: View, cx: number, cy: number, newK: number): View {
	const r = newK / view.k;
	return { x: cx - (cx - view.x) * r, y: cy - (cy - view.y) * r, k: newK };
}

export function screenToWorld(view: View, sx: number, sy: number): { x: number; y: number } {
	return { x: (sx - view.x) / view.k, y: (sy - view.y) / view.k };
}

export function visibleWorldRect(view: View, size: Size, margin = 0): Rect {
	return {
		left: (0 - view.x) / view.k - margin,
		top: (0 - view.y) / view.k - margin,
		right: (size.w - view.x) / view.k + margin,
		bottom: (size.h - view.y) / view.k + margin,
	};
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
	return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

/** View that centres `rect` in `size`, scaled to fit with padding, capped at maxK. */
export function fitRect(rect: Rect, size: Size, padding: number, maxK = Infinity): View {
	const rw = Math.max(1, rect.right - rect.left);
	const rh = Math.max(1, rect.bottom - rect.top);
	const k = Math.min(maxK, Math.max(0.01, Math.min((size.w - padding * 2) / rw, (size.h - padding * 2) / rh)));
	const cx = (rect.left + rect.right) / 2;
	const cy = (rect.top + rect.bottom) / 2;
	return { k, x: size.w / 2 - cx * k, y: size.h / 2 - cy * k };
}

/** View centred on world point (wx, wy) at scale k. */
export function centerOn(wx: number, wy: number, k: number, size: Size): View {
	return { k, x: size.w / 2 - wx * k, y: size.h / 2 - wy * k };
}

/**
 * Keep the content bounds from being lost: at least `margin` screen pixels of the
 * content must remain inside the viewport on each axis.
 */
export function clampPan(view: View, size: Size, bounds: Rect, margin: number): View {
	const axis = (pos: number, viewLen: number, lo: number, hi: number): number => {
		const min = margin - hi * view.k;
		const max = viewLen - margin - lo * view.k;
		if (min > max) return (min + max) / 2;
		return clamp(pos, min, max);
	};
	return {
		k: view.k,
		x: axis(view.x, size.w, bounds.left, bounds.right),
		y: axis(view.y, size.h, bounds.top, bounds.bottom),
	};
}

/** Normalise a wheel event delta to pixels (lines → ~16px, pages → viewport). */
export function wheelDeltaPx(delta: number, deltaMode: number, pageSize: number): number {
	if (deltaMode === 1) return delta * 16;
	if (deltaMode === 2) return delta * pageSize;
	return delta;
}

/** Multiplicative zoom factor for a wheel delta (negative delta = zoom in). */
export function zoomFactorFromWheel(deltaPx: number, pinch: boolean): number {
	const d = clamp(deltaPx, -120, 120);
	return Math.exp(-d * (pinch ? 0.01 : 0.0018));
}

/**
 * Heuristic: precise trackpad scrolling produces small / fractional / horizontal deltas;
 * a classic mouse wheel produces large coarse steps.
 */
export function looksLikeTrackpad(e: { deltaX: number; deltaY: number; deltaMode: number; ctrlKey: boolean }): boolean {
	if (e.ctrlKey || e.deltaMode !== 0) return false;
	if (e.deltaX !== 0) return true;
	const ay = Math.abs(e.deltaY);
	return ay < 40 || !Number.isInteger(e.deltaY);
}
