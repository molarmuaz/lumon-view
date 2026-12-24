import { ItemView, TFile, TFolder, debounce } from "obsidian";
import type { ViewStateResult, WorkspaceLeaf } from "obsidian";
import { SpatialCanvas } from "./canvas/spatialCanvas.ts";
import { VaultIndex } from "./data/vaultIndex.ts";
import type { ChangeEvent } from "./data/vaultIndex.ts";
import type LumonPlugin from "./main.ts";
import { openFile, showItemMenu } from "./ui/fileActions.ts";
import { Footer } from "./ui/footer.ts";
import { Header } from "./ui/header.ts";
import { describeFile } from "./ui/recordInfo.ts";

export const VIEW_TYPE_LUMON = "lumon-view";

export class LumonView extends ItemView {
	private plugin: LumonPlugin;
	private index: VaultIndex;
	private header!: Header;
	private footer!: Footer;
	private canvas!: SpatialCanvas;
	private rootEl!: HTMLElement;
	private introEl: HTMLElement | null = null;
	private introTimer = 0;
	private folder: TFolder;
	private pendingPath: string | null = null;
	private files: TFile[] = [];

	constructor(leaf: WorkspaceLeaf, plugin: LumonPlugin) {
		super(leaf);
		this.plugin = plugin;
		this.index = new VaultIndex(this.app);
		this.folder = this.index.root;
		this.navigation = true;
	}

	getViewType(): string { return VIEW_TYPE_LUMON; }
	getDisplayText(): string { return "Lumon"; }
	getIcon(): string { return "layout-grid"; }

	getState(): Record<string, unknown> {
		return { folder: this.folder.isRoot() ? "" : this.folder.path };
	}

	async setState(state: unknown, result: ViewStateResult): Promise<void> {
		const path = (state as { folder?: string } | null)?.folder ?? "";
		if (this.canvas) this.navigate(this.index.getFolder(path) ?? this.index.root, true);
		else this.pendingPath = path;
		await super.setState(state, result);
	}

	async onOpen(): Promise<void> {
		const s = this.plugin.settings;
		this.contentEl.empty();
		this.contentEl.addClass("lumon-view-content");
		this.rootEl = this.contentEl.createDiv({ cls: "lumon-root" });

		this.header = new Header(this.rootEl, this.index.vaultName, {
			search: (q) => this.index.search(q),
			openFile: (f, e) => void openFile(this.app, f, e, this.plugin.settings),
			locateFile: (f) => this.locate(f),
			enterFolder: (f) => this.navigate(f, true),
		});
		this.canvas = new SpatialCanvas(this.rootEl, {
			onOpen: (f, e) => void openFile(this.app, f, e, this.plugin.settings),
			onContext: (f, e) => this.menu(f, e),
			describe: (f) => describeFile(this.app, f),
			onKey: (e) => {
				if (e.key === "/") { e.preventDefault(); this.header.focusSearch(); return true; }
				if (e.key === "Backspace" && !this.folder.isRoot() && this.folder.parent) { e.preventDefault(); this.navigate(this.folder.parent, true); return true; }
				return false;
			},
		}, { trackpadPan: s.trackpadPan, drift: s.drift });
		this.footer = new Footer(this.rootEl, {
			navigate: (f) => this.navigate(f, true),
			context: (f, e) => this.menu(f, e),
		});

		// Event-driven updates; handlers are auto-unregistered when the view unloads.
		const refresh = debounce((reset: boolean) => this.refresh(reset), 200, true);
		this.index.watch(this, (e: ChangeEvent) => {
			if (e.kind === "modify") {
				// Content edits only matter when the file is listed here (mtime / sort order).
				if (e.file.parent !== this.folder) { this.updateStats(); return; }
			}
			this.header.setStats(this.index.stats(), this.files.length, true);
			refresh(false);
		});

		const start = this.pendingPath !== null ? this.index.getFolder(this.pendingPath) : null;
		this.navigate(start ?? this.index.root, true);
		this.playIntro();
	}

	async onClose(): Promise<void> {
		window.clearTimeout(this.introTimer);
		this.introEl?.remove();
		this.introEl = null;
		this.canvas?.destroy();
		this.header?.destroy();
		this.footer?.destroy();
		this.contentEl.empty();
	}

	/** Called by the plugin when settings change. */
	applySettings(): void {
		this.canvas.applyOptions({ trackpadPan: this.plugin.settings.trackpadPan, drift: this.plugin.settings.drift });
		this.refresh(false);
	}

	focusSearch(): void { this.header.focusSearch(); }

	private playIntro(): void {
		const intro = this.rootEl.createDiv({ cls: "lumon-intro", attr: { title: "Click to skip" } });
		const logo = intro.createDiv({ cls: "lumon-intro-logo" });
		const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
		svg.setAttribute("class", "lumon-intro-svg");
		svg.setAttribute("width", "48");
		svg.setAttribute("height", "48");
		svg.setAttribute("viewBox", "0 0 48 48");
		svg.setAttribute("fill", "none");
		const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
		path.setAttribute("fill-rule", "evenodd");
		path.setAttribute("clip-rule", "evenodd");
		path.setAttribute("d", "M8 0C3.58172 0 0 3.58172 0 8V40C0 44.4183 3.58172 48 8 48H40C44.4183 48 48 44.4183 48 40V8C48 3.58172 44.4183 0 40 0H8ZM36 28.75C36 24.2402 32.0006 16.6575 24 6C15.9994 16.6575 12 24.2402 12 28.75C12 35.5155 17.3726 41 24 41C30.6274 41 36 35.5155 36 28.75Z");
		svg.appendChild(path);
		logo.appendChild(svg);

		const text = logo.createSpan({ cls: "lumon-intro-text" });
		text.appendText("LUM");
		text.createSpan({ cls: "e", text: "O" });
		text.appendText("N");
		logo.createSpan({ cls: "lumon-intro-bg" });
		logo.createSpan({ cls: "lumon-intro-circles" });

		const dismiss = (): void => {
			window.clearTimeout(this.introTimer);
			intro.remove();
			if (this.introEl === intro) this.introEl = null;
		};
		intro.addEventListener("click", dismiss, { once: true });
		this.introTimer = window.setTimeout(dismiss, 4900);
		this.introEl = intro;
	}

	// ------------------------------------------------------------------ navigation

	navigate(folder: TFolder, reset: boolean): void {
		this.folder = folder;
		this.refresh(reset);
		// Persist the location in the workspace layout.
		this.app.workspace.requestSaveLayout();
	}

	private refresh(reset: boolean): void {
		// The current folder may have been deleted or renamed away from underneath us.
		if (!this.folder.isRoot() && this.app.vault.getAbstractFileByPath(this.folder.path) !== this.folder) {
			this.folder = this.index.root;
			reset = true;
		}
		this.files = this.index.listFiles(this.folder, this.plugin.settings.sort);
		const summary = this.index.summarize(this.folder);
		this.canvas.setRecords(this.files, reset);
		if (!this.files.length) {
			this.canvas.setEmptyMessage(summary.folders
				? ["NO RECORDS IN THIS DEPARTMENT", `${summary.folders} SUB-DEPARTMENT${summary.folders === 1 ? "" : "S"} AVAILABLE BELOW`]
				: ["THIS DEPARTMENT IS EMPTY"]);
		}
		const trail: TFolder[] = [];
		for (let f: TFolder | null = this.folder; f; f = f.parent) trail.unshift(f);
		const bins = this.index.listFolders(this.folder).map((f) => ({ folder: f, summary: this.index.summarize(f) }));
		this.footer.render(trail, this.index.vaultName, bins, summary);
		this.header.setStats(this.index.stats(), this.files.length, false);
	}

	private updateStats(): void {
		this.header.setStats(this.index.stats(), this.files.length, false);
	}

	private locate(file: TFile): void {
		if (file.parent && file.parent !== this.folder) this.navigate(file.parent, true);
		// Let the new field lay out before animating to the record.
		window.requestAnimationFrame(() => this.canvas.focusRecord(file));
	}

	private menu(item: TFile | TFolder, evt: MouseEvent): void {
		showItemMenu(this.app, item, evt, {
			open: (f) => void openFile(this.app, f, null, this.plugin.settings),
			enter: (f) => this.navigate(f, true),
		});
	}
}
