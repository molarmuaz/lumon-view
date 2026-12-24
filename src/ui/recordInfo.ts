import type { App, TFile } from "obsidian";
import { classify, formatDate, formatSize } from "../util/format.ts";

/** Hover metadata for a record, read from Obsidian's metadata cache (no file reads). */
export function describeFile(app: App, file: TFile): Array<[string, string]> {
	const rows: Array<[string, string]> = [
		["TYPE", `${classify(file.extension)} (.${file.extension})`],
		["MODIFIED", formatDate(file.stat.mtime)],
		["CREATED", formatDate(file.stat.ctime)],
		["SIZE", formatSize(file.stat.size)],
		["LOCATION", file.parent && !file.parent.isRoot() ? `/${file.parent.path}` : "/"],
	];
	if (file.extension === "md") {
		const cache = app.metadataCache.getFileCache(file);
		if (cache) {
			const links = cache.links?.length ?? 0;
			const tags = new Set<string>();
			for (const t of cache.tags ?? []) tags.add(t.tag);
			const fm = cache.frontmatter?.tags as unknown;
			if (Array.isArray(fm)) for (const t of fm) tags.add(`#${String(t)}`);
			else if (typeof fm === "string") for (const t of fm.split(/[,\s]+/).filter(Boolean)) tags.add(`#${t}`);
			if (links) rows.push(["LINKS", String(links)]);
			if (tags.size) rows.push(["TAGS", Array.from(tags).slice(0, 4).join(" ") + (tags.size > 4 ? " …" : "")]);
		}
	}
	return rows;
}
