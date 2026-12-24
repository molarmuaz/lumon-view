import test from "node:test";
import assert from "node:assert/strict";
import { centerOn, clampPan, fitRect, looksLikeTrackpad, screenToWorld, visibleWorldRect, zoomAt, zoomFactorFromWheel } from "../src/canvas/viewport.ts";
import { COLS, DEFAULT_LAYOUT as L, PER_SECTOR, layoutBounds, sectorCount, sectorsWide, slotFor, visibleIndices } from "../src/canvas/layout.ts";

const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} !~ ${b}`);

test("zoomAt keeps the world point under the cursor fixed", () => {
	const v = { x: 37, y: -120, k: 0.8 };
	for (const [cx, cy, nk] of [[10, 10, 2], [640, 300, 0.3], [999, 1, 3.7]] as const) {
		const before = screenToWorld(v, cx, cy);
		const after = screenToWorld(zoomAt(v, cx, cy, nk), cx, cy);
		near(before.x, after.x); near(before.y, after.y);
	}
});

test("zoom in then out at the same cursor returns to the original view", () => {
	const v = { x: 50, y: 20, k: 1 };
	const back = zoomAt(zoomAt(v, 300, 200, 2.5), 300, 200, 1);
	near(back.x, v.x); near(back.y, v.y); near(back.k, 1);
});

test("fitRect centres and scales", () => {
	const v = fitRect({ left: 0, top: 0, right: 1280, bottom: 720 }, { w: 1280, h: 720 }, 0);
	near(v.k, 1); near(v.x, 0); near(v.y, 0);
	const c = centerOn(100, 100, 2, { w: 400, h: 400 });
	near(c.x, 0); near(c.y, 0);
});

test("clampPan never loses the content", () => {
	const size = { w: 1000, h: 600 };
	const bounds = { left: 0, top: 0, right: 1280, bottom: 720 };
	const far = clampPan({ x: 99999, y: -99999, k: 1 }, size, bounds, 150);
	assert.ok(far.x <= size.w - 150 && far.y >= 150 - bounds.bottom);
	const ok = clampPan({ x: -100, y: -50, k: 1 }, size, bounds, 150);
	assert.deepEqual(ok, { x: -100, y: -50, k: 1 });
});

test("visibleWorldRect inverts the transform", () => {
	const r = visibleWorldRect({ x: 100, y: 50, k: 2 }, { w: 800, h: 400 });
	near(r.left, -50); near(r.top, -25); near(r.right, 350); near(r.bottom, 175);
});

test("wheel helpers", () => {
	assert.ok(zoomFactorFromWheel(-100, false) > 1);
	assert.ok(zoomFactorFromWheel(100, false) < 1);
	near(zoomFactorFromWheel(-100, false) * zoomFactorFromWheel(100, false), 1);
	assert.ok(zoomFactorFromWheel(-100000, false) <= Math.exp(120 * 0.0018) + 1e-9, "single events are clamped");
	assert.equal(looksLikeTrackpad({ deltaX: 0, deltaY: 100, deltaMode: 0, ctrlKey: false }), false);
	assert.equal(looksLikeTrackpad({ deltaX: 3, deltaY: 4, deltaMode: 0, ctrlKey: false }), true);
	assert.equal(looksLikeTrackpad({ deltaX: 0, deltaY: 3, deltaMode: 0, ctrlKey: true }), false);
});

test("layout: first sector is a 4x4 block; sectors tile without overlap", () => {
	assert.equal(sectorCount(0), 1);
	assert.equal(sectorCount(16), 1);
	assert.equal(sectorCount(17), 2);
	assert.equal(sectorsWide(7), 3);
	const s0 = Array.from({ length: PER_SECTOR }, (_, i) => slotFor(i, 100, L));
	assert.equal(new Set(s0.map((s) => `${s.x},${s.y}`)).size, 16);
	assert.equal(Math.max(...s0.map((s) => s.x + s.w)), COLS * L.cellW);
	const seen = new Set<string>();
	for (let i = 0; i < 500; i++) { const s = slotFor(i, 500, L); const key = `${s.x},${s.y}`; assert.ok(!seen.has(key)); seen.add(key); }
	const b = layoutBounds(500, L);
	for (let i = 0; i < 500; i++) { const s = slotFor(i, 500, L); assert.ok(s.x >= b.left && s.x + s.w <= b.right && s.y + s.h <= b.bottom); }
});

test("visibleIndices culls to the viewport", () => {
	const total = 1000;
	const first = visibleIndices(total, L, { left: 0, top: 0, right: 4 * L.cellW, bottom: 4 * L.cellH });
	assert.equal(first.length, 16);
	assert.deepEqual(first.slice().sort((a, b) => a - b), Array.from({ length: 16 }, (_, i) => i));
	const tiny = visibleIndices(total, L, { left: 1, top: 1, right: 2, bottom: 2 });
	assert.deepEqual(tiny, [0]);
});
