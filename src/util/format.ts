export interface KindInfo { label: string }

const IMAGE = new Set(["png", "jpg", "jpeg", "gif", "svg", "webp", "bmp", "avif"]);
const AUDIO = new Set(["mp3", "wav", "m4a", "ogg", "flac", "webm"]);
const VIDEO = new Set(["mp4", "mov", "mkv", "ogv"]);

/** Classification label shown on each record. */
export function classify(ext: string): string {
	const e = ext.toLowerCase();
	if (e === "md") return "NOTE";
	if (e === "canvas") return "CANVAS";
	if (e === "base") return "BASE";
	if (e === "pdf") return "DOCUMENT";
	if (IMAGE.has(e)) return "IMAGE";
	if (AUDIO.has(e)) return "AUDIO";
	if (VIDEO.has(e)) return "VIDEO";
	return e ? e.toUpperCase() : "FILE";
}

const pad = (n: number): string => String(n).padStart(2, "0");

export function formatDate(ms: number): string {
	const d = new Date(ms);
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatShortDate(ms: number): string {
	const d = new Date(ms);
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function formatSize(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	if (bytes < 1024 ** 3) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
	return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

export function pad2(n: number): string {
	return pad(n);
}
