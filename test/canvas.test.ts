import test from "node:test";
import assert from "node:assert/strict";
import { FakeEl, installDom, settle } from "./fakeDom.ts";

installDom();
const { SpatialCanvas } = await import("../src/canvas/spatialCanvas.ts");

function mkFiles(n: number) {
	return Array.from({ length: n }, (_, i) => ({
		basename: `Record ${i}`, extension: "md", name: `Record ${i}.md`, path: `Record ${i}.md`,
		stat: { mtime: Date.now(), ctime: Date.now(), size: 10 }, parent: { isRoot: () => true, path: "/" },
	})) as any[];
}

function setup(n: number, size = { w: 1280, h: 720 }) {
	const parent = new FakeEl();
	const opened: any[] = [];
	const canvas = new SpatialCanvas(parent as any, {
		onOpen: (f) => opened.push(f), onContext: () => {}, describe: () => [["TYPE", "NOTE"]],
	}, { trackpadPan: true, drift: false });
	const el = (canvas as any).el as FakeEl;
	el.clientWidth = size.w; el.clientHeight = size.h;
	el.rect = { left: 0, top: 0, width: size.w, height: size.h, right: size.w, bottom: size.h };
	(canvas as any).onResize();
	const files = mkFiles(n);
	canvas.setRecords(files, true);
	return { canvas, el, files, opened };
}

const world = (v: { x: number; y: number; k: number }, sx: number, sy: number) => ({ x: (sx - v.x) / v.k, y: (sy - v.y) / v.k });

test("initial view shows 16 records (4×4) for a large folder", () => {
	const { canvas } = setup(500);
	assert.equal(canvas.getRenderedCount(), 16);
});

test("small window still renders a bounded, culled set", () => {
	const { canvas } = setup(500, { w: 700, h: 420 });
	assert.ok(canvas.getRenderedCount() >= 9 && canvas.getRenderedCount() <= 25, String(canvas.getRenderedCount()));
});

test("wheel zoom is centred on the cursor and settles", () => {
	const { canvas, el } = setup(500);
	const cx = 900, cy = 200;
	const before = world(canvas.getView(), cx, cy);
	for (let i = 0; i < 5; i++) el.dispatch("wheel", { clientX: cx, clientY: cy, deltaX: 0, deltaY: -100, deltaMode: 0, ctrlKey: false });
	settle();
	const v = canvas.getView();
	assert.ok(v.k > 1.5, `zoomed in: k=${v.k}`);
	const after = world(v, cx, cy);
	assert.ok(Math.abs(after.x - before.x) < 0.01 && Math.abs(after.y - before.y) < 0.01, `anchor drift ${JSON.stringify([before, after])}`);
	// and out again
	for (let i = 0; i < 12; i++) el.dispatch("wheel", { clientX: cx, clientY: cy, deltaX: 0, deltaY: 100, deltaMode: 0, ctrlKey: false });
	settle();
	assert.ok(canvas.getView().k < v.k);
});

test("zoom is bounded on both ends", () => {
	const { canvas, el } = setup(500);
	for (let i = 0; i < 80; i++) el.dispatch("wheel", { clientX: 600, clientY: 300, deltaX: 0, deltaY: -100, deltaMode: 0, ctrlKey: false });
	settle();
	const hi = canvas.getView().k;
	for (let i = 0; i < 200; i++) el.dispatch("wheel", { clientX: 600, clientY: 300, deltaX: 0, deltaY: 100, deltaMode: 0, ctrlKey: false });
	settle();
	const lo = canvas.getView().k;
	assert.ok(hi / lo > 5 && hi < 20 && lo > 0.02, `hi=${hi} lo=${lo}`);
	assert.ok(canvas.getRenderedCount() < 600);
});

test("drag pans, captures the pointer, and suppresses the click", async () => {
	const { canvas, el, opened } = setup(40);
	const rec = el.all("lumon-rec")[0]!;
	const v0 = canvas.getView();
	rec.dispatch("pointerdown", { button: 0, pointerId: 1, clientX: 400, clientY: 300 });
	el.dispatch("pointermove", { pointerId: 1, clientX: 460, clientY: 340 });
	assert.equal(el.captured, 1);
	assert.ok(el.hasClass("is-grabbing"));
	el.dispatch("pointerup", { pointerId: 1, clientX: 460, clientY: 340 });
	el.dispatch("click", { target: rec });
	const v1 = canvas.getView();
	assert.ok(Math.abs(v1.x - (v0.x + 60)) < 0.01 && Math.abs(v1.y - (v0.y + 40)) < 0.01, JSON.stringify([v0, v1]));
	assert.equal(opened.length, 0, "drag must not open a file");
	assert.ok(!el.hasClass("is-grabbing"));
	await new Promise((r) => setTimeout(r, 5));
	el.dispatch("click", { target: rec });
	assert.equal(opened.length, 1, "a plain click afterwards opens the record");
});

test("a click without movement opens the right file", () => {
	const { el, files, opened } = setup(40);
	const rec = el.all("lumon-rec").find((r) => r.dataset.index === "5")!;
	rec.dispatch("pointerdown", { button: 0, pointerId: 2, clientX: 10, clientY: 10 });
	rec.dispatch("pointermove", { pointerId: 2, clientX: 11, clientY: 11 });
	rec.dispatch("pointerup", { pointerId: 2, clientX: 11, clientY: 11 });
	rec.dispatch("click", {});
	assert.equal(opened[0], files[5]);
});

test("losing the pointer ends the drag cleanly (release outside the canvas)", () => {
	const { el } = setup(40);
	el.dispatch("pointerdown", { button: 0, pointerId: 3, clientX: 10, clientY: 10, target: el });
	el.dispatch("pointermove", { pointerId: 3, clientX: 90, clientY: 90 });
	assert.ok(el.hasClass("is-grabbing"));
	el.dispatch("lostpointercapture", {});
	assert.ok(!el.hasClass("is-grabbing"));
});

test("panning far away wraps infinitely with bounded DOM; HOME restores the 4×4 view", () => {
	const { canvas, el } = setup(500);
	el.dispatch("pointerdown", { button: 0, pointerId: 4, clientX: 0, clientY: 0, target: el });
	el.dispatch("pointermove", { pointerId: 4, clientX: 100000, clientY: 100000 });
	el.dispatch("pointerup", { pointerId: 4 });
	assert.ok(canvas.getView().x > 50000, "infinite pan moves freely");
	assert.ok(canvas.getRenderedCount() >= 16 && canvas.getRenderedCount() < 50);
	canvas.goHome(false);
	assert.equal(canvas.getRenderedCount(), 16);
});

test("trackpad-like wheel pans instead of zooming", () => {
	const { canvas, el } = setup(100);
	const v0 = canvas.getView();
	el.dispatch("wheel", { clientX: 600, clientY: 300, deltaX: 8, deltaY: 12, deltaMode: 0, ctrlKey: false });
	const v1 = canvas.getView();
	assert.equal(v1.k, v0.k);
	assert.ok(v1.x < v0.x && v1.y < v0.y);
});

test("setRecords(refresh) keeps the user's view", () => {
	const { canvas, el, files } = setup(100);
	el.dispatch("wheel", { clientX: 600, clientY: 300, deltaX: 0, deltaY: -100, deltaMode: 0, ctrlKey: false });
	settle();
	const v = canvas.getView();
	canvas.setRecords(files.slice(0, 99), false);
	assert.deepEqual(canvas.getView(), v);
});

test("empty folder renders nothing and shows the empty state", () => {
	const { canvas, el } = setup(0);
	assert.equal(canvas.getRenderedCount(), 0);
	assert.ok(el.all("lumon-empty")[0]!.hasClass("is-visible"));
});
