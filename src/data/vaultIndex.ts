/** Vault data access. Read-only: this module never writes to the vault. */
import { TFile, TFolder } from "obsidian";
import type { App, Component, TAbstractFile } from "obsidian";

export interface VaultStats { records: number; notes: number; folders: number; modified24h: number }
export interface FolderSummary { files: number; folders: number }
export interface ChangeEvent { kind: "create" | "delete" | "rename" | "modify"; file: TAbstractFile; oldPath?: string }
export type SortMode = "name" | "modified";
export interface SearchHit { item: TFile | TFolder; score: number }

const DAY = 24 * 3600 * 1000;
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export class VaultIndex {
	private app: App;
	private statsCache: VaultStats | null = null;

	constructor(app: App) {
		this.app = app;
	}

	get vaultName(): string {
		return this.app.vault.getName();
	}

	get root(): TFolder {
		return this.app.vault.getRoot();
	}

	getFolder(path: string): TFolder | null {
		if (!path || path === "/") return this.root;
		const f = this.app.vault.getAbstractFileByPath(path);
		return f instanceof TFolder ? f : null;
	}

	/** Event-driven: the owner component unregisters the handlers when it unloads. */
	watch(owner: Component, cb: (e: ChangeEvent) => void): void {
		const v = this.app.vault;
		owner.registerEvent(v.on("create", (file) => { this.statsCache = null; cb({ kind: "create", file }); }));
		owner.registerEvent(v.on("delete", (file) => { this.statsCache = null; cb({ kind: "delete", file }); }));
		owner.registerEvent(v.on("rename", (file, oldPath) => { this.statsCache = null; cb({ kind: "rename", file, oldPath }); }));
		owner.registerEvent(v.on("modify", (file) => { this.statsCache = null; cb({ kind: "modify", file }); }));
	}

	listFiles(folder: TFolder, sort: SortMode): TFile[] {
		const files = folder.children.filter((c): c is TFile => c instanceof TFile);
		if (sort === "modified") files.sort((a, b) => b.stat.mtime - a.stat.mtime || collator.compare(a.name, b.name));
		else files.sort((a, b) => collator.compare(a.name, b.name));
		return files;
	}

	listFolders(folder: TFolder): TFolder[] {
		return folder.children.filter((c): c is TFolder => c instanceof TFolder).sort((a, b) => collator.compare(a.name, b.name));
	}

	summarize(folder: TFolder): FolderSummary {
		let files = 0;
		let folders = 0;
		for (const c of folder.children) {
			if (c instanceof TFolder) folders++;
			else files++;
		}
		return { files, folders };
	}

	/** Real vault statistics, cached until a vault event invalidates them. */
	stats(): VaultStats {
		if (this.statsCache) return this.statsCache;
		const all = this.app.vault.getAllLoadedFiles();
		const now = Date.now();
		let records = 0, notes = 0, folders = 0, recent = 0;
		for (const f of all) {
			if (f instanceof TFile) {
				records++;
				if (f.extension === "md") notes++;
				if (now - f.stat.mtime < DAY) recent++;
			} else if (f instanceof TFolder && !f.isRoot()) folders++;
		}
		this.statsCache = { records, notes, folders, modified24h: recent };
		return this.statsCache;
	}

	/** Filename / path search over every file and folder in the vault. */
	search(query: string, limit = 12): SearchHit[] {
		const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
		if (!tokens.length) return [];
		const hits: SearchHit[] = [];
		for (const f of this.app.vault.getAllLoadedFiles()) {
			if (f.path === "/" ) continue;
			if (!(f instanceof TFile || f instanceof TFolder)) continue;
			const path = f.path.toLowerCase();
			if (!tokens.every((t) => path.includes(t))) continue;
			const name = (f instanceof TFile ? f.basename : f.name).toLowerCase();
			let score = 0;
			for (const t of tokens) {
				if (name === t) score += 100;
				else if (name.startsWith(t)) score += 60;
				else if (name.includes(t)) score += 30;
				else score += 5;
			}
			if (f instanceof TFile) score += Math.min(10, Math.max(0, 10 - (Date.now() - f.stat.mtime) / (30 * DAY)));
			hits.push({ item: f, score });
		}
		hits.sort((a, b) => b.score - a.score);
		return hits.slice(0, limit);
	}
}
