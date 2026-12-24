/** File and folder interactions. Every mutation goes through Obsidian's FileManager. */
import { FuzzySuggestModal, Keymap, Menu, Modal, Notice, Platform, Setting, TFile, TFolder, normalizePath } from "obsidian";
import type { App, TAbstractFile, WorkspaceLeaf } from "obsidian";
import type { LumonSettings } from "../settings.ts";

/** Open a file in the native editor, without replacing the Lumon view. */
export async function openFile(app: App, file: TFile, evt: MouseEvent | KeyboardEvent | null, settings: LumonSettings): Promise<void> {
	const mod = evt ? Keymap.isModEvent(evt) : false;
	let leaf: WorkspaceLeaf;
	if (mod) {
		leaf = app.workspace.getLeaf(mod);
	} else if (settings.openMode === "reuse") {
		// Reuse an existing editor in the main area; otherwise open beside Lumon.
		const existing = app.workspace.getLeavesOfType("markdown").find((l) => l.getRoot() === app.workspace.rootSplit);
		leaf = existing ?? app.workspace.getLeaf("split", "vertical");
	} else {
		leaf = app.workspace.getLeaf("tab");
	}
	try {
		await leaf.openFile(file);
		app.workspace.setActiveLeaf(leaf, { focus: true });
	} catch (err) {
		new Notice(`Lumon: cannot open ${file.name} in Obsidian.`);
		console.error("[lumon] openFile failed", err);
	}
}

class PromptModal extends Modal {
	private value: string;
	private title: string;
	private cta: string;
	private onSubmit: (v: string) => void;

	constructor(app: App, title: string, value: string, cta: string, onSubmit: (v: string) => void) {
		super(app);
		this.title = title;
		this.value = value;
		this.cta = cta;
		this.onSubmit = onSubmit;
	}

	onOpen(): void {
		this.titleEl.setText(this.title);
		const submit = (): void => {
			const v = this.value.trim();
			if (!v) return;
			this.close();
			this.onSubmit(v);
		};
		new Setting(this.contentEl).addText((t) => {
			t.setValue(this.value).onChange((v) => { this.value = v; });
			t.inputEl.addClass("lumon-modal-input");
			t.inputEl.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); submit(); } });
			window.setTimeout(() => { t.inputEl.focus(); t.inputEl.select(); }, 0);
		});
		new Setting(this.contentEl).addButton((b) => b.setButtonText(this.cta).setCta().onClick(submit));
	}
}

class ConfirmModal extends Modal {
	private message: string;
	private cta: string;
	private onConfirm: () => void;

	constructor(app: App, message: string, cta: string, onConfirm: () => void) {
		super(app);
		this.message = message;
		this.cta = cta;
		this.onConfirm = onConfirm;
	}

	onOpen(): void {
		this.titleEl.setText("Confirm deletion");
		this.contentEl.createEl("p", { text: this.message });
		new Setting(this.contentEl)
			.addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()))
			.addButton((b) => b.setButtonText(this.cta).setWarning().onClick(() => { this.close(); this.onConfirm(); }));
	}
}

class FolderPicker extends FuzzySuggestModal<TFolder> {
	private folders: TFolder[];
	private onChoose: (f: TFolder) => void;

	constructor(app: App, folders: TFolder[], onChoose: (f: TFolder) => void) {
		super(app);
		this.folders = folders;
		this.onChoose = onChoose;
		this.setPlaceholder("Move to which folder?");
	}

	getItems(): TFolder[] { return this.folders; }
	getItemText(f: TFolder): string { return f.isRoot() ? "/" : f.path; }
	onChooseItem(f: TFolder): void { this.onChoose(f); }
}

function allFolders(app: App): TFolder[] {
	return app.vault.getAllLoadedFiles().filter((f): f is TFolder => f instanceof TFolder);
}

export function renameItem(app: App, item: TFile | TFolder): void {
	const isFile = item instanceof TFile;
	const current = isFile ? item.basename : item.name;
	new PromptModal(app, `Rename ${isFile ? "record" : "department"}`, current, "Rename", (name) => {
		if (/[\\/:*?"<>|]/.test(name)) { new Notice("Lumon: that name contains characters Obsidian does not allow."); return; }
		const parent = item.parent && !item.parent.isRoot() ? `${item.parent.path}/` : "";
		const ext = isFile && item.extension ? `.${item.extension}` : "";
		const dest = normalizePath(`${parent}${name}${ext}`);
		if (dest !== item.path && app.vault.getAbstractFileByPath(dest)) { new Notice("Lumon: an item with that name already exists."); return; }
		void app.fileManager.renameFile(item, dest).catch((e: unknown) => new Notice(`Lumon: rename failed (${String(e)})`));
	}).open();
}

export function moveItem(app: App, item: TFile | TFolder): void {
	const blocked = (f: TFolder): boolean => item instanceof TFolder && (f === item || f.path.startsWith(`${item.path}/`));
	const folders = allFolders(app).filter((f) => f !== item.parent && !blocked(f));
	new FolderPicker(app, folders, (dest) => {
		const target = normalizePath(dest.isRoot() ? item.name : `${dest.path}/${item.name}`);
		if (app.vault.getAbstractFileByPath(target)) { new Notice("Lumon: the destination already contains an item with that name."); return; }
		void app.fileManager.renameFile(item, target).catch((e: unknown) => new Notice(`Lumon: move failed (${String(e)})`));
	}).open();
}

export function deleteItem(app: App, item: TFile | TFolder): void {
	const kind = item instanceof TFile ? "record" : "department and everything in it";
	new ConfirmModal(app, `Delete "${item.name}"? This ${kind} will be removed using your Obsidian "Deleted files" preference (system trash by default).`, "Delete", () => {
		void app.fileManager.trashFile(item).catch((e: unknown) => new Notice(`Lumon: delete failed (${String(e)})`));
	}).open();
}

/**
 * Reveal in Obsidian's File Explorer. There is no public API for this: we use the
 * file-explorer view's `revealInFolder` if present and degrade to a notice otherwise.
 */
export function revealInExplorer(app: App, item: TAbstractFile): void {
	const leaf = app.workspace.getLeavesOfType("file-explorer")[0];
	const view = leaf?.view as unknown as { revealInFolder?: (f: TAbstractFile) => void } | undefined;
	if (leaf && view && typeof view.revealInFolder === "function") {
		void app.workspace.revealLeaf(leaf);
		view.revealInFolder(item);
	} else {
		new Notice("Lumon: the File Explorer is not available to reveal this item.");
	}
}

/** Reveal in the OS file manager. Undocumented desktop API, guarded. */
export function showInSystem(app: App, item: TAbstractFile): void {
	const a = app as unknown as { showInFolder?: (p: string) => void };
	if (Platform.isDesktopApp && typeof a.showInFolder === "function") a.showInFolder(item.path);
	else new Notice("Lumon: showing items in the system file manager is not available here.");
}

export interface MenuHooks {
	open(file: TFile): void;
	enter(folder: TFolder): void;
	locate?(file: TFile): void;
}

export function showItemMenu(app: App, item: TFile | TFolder, evt: MouseEvent, hooks: MenuHooks): void {
	const menu = new Menu();
	if (item instanceof TFile) {
		menu.addItem((i) => i.setTitle("Open").setIcon("file-text").onClick(() => hooks.open(item)));
		menu.addItem((i) => i.setTitle("Open in new tab").setIcon("file-plus").onClick(() => {
			void app.workspace.getLeaf("tab").openFile(item);
		}));
	} else {
		menu.addItem((i) => i.setTitle("Enter department").setIcon("folder-open").onClick(() => hooks.enter(item)));
	}
	menu.addSeparator();
	menu.addItem((i) => i.setTitle("Rename…").setIcon("pencil").onClick(() => renameItem(app, item)));
	menu.addItem((i) => i.setTitle("Move to…").setIcon("folder-input").onClick(() => moveItem(app, item)));
	menu.addSeparator();
	menu.addItem((i) => i.setTitle("Reveal in File Explorer").setIcon("folder-search").onClick(() => revealInExplorer(app, item)));
	if (Platform.isDesktopApp) menu.addItem((i) => i.setTitle("Show in system explorer").setIcon("external-link").onClick(() => showInSystem(app, item)));
	menu.addSeparator();
	menu.addItem((i) => i.setTitle("Delete…").setIcon("trash").setWarning(true).onClick(() => deleteItem(app, item)));
	app.workspace.trigger("file-menu", menu, item, "lumon-view");
	menu.showAtMouseEvent(evt);
}
