import { Plugin, PluginSettingTab, Setting } from "obsidian";
import type { App } from "obsidian";
import { DEFAULT_SETTINGS } from "./settings.ts";
import type { LumonSettings } from "./settings.ts";
import { LumonView, VIEW_TYPE_LUMON } from "./view.ts";

export default class LumonPlugin extends Plugin {
	settings: LumonSettings = { ...DEFAULT_SETTINGS };

	async onload(): Promise<void> {
		await this.loadSettings();
		this.registerView(VIEW_TYPE_LUMON, (leaf) => new LumonView(leaf, this));
		this.addRibbonIcon("layout-grid", "Open Lumon workstation", () => void this.activate());
		this.addCommand({ id: "open", name: "Open workstation", callback: () => void this.activate() });
		this.addCommand({
			id: "search",
			name: "Search records",
			callback: async () => {
				const view = await this.activate();
				view?.focusSearch();
			},
		});
		this.addSettingTab(new LumonSettingTab(this.app, this));
		this.app.workspace.onLayoutReady(() => {
			if (this.settings.openOnStartup && this.app.workspace.getLeavesOfType(VIEW_TYPE_LUMON).length === 0) void this.activate();
		});
	}

	onunload(): void {
		// Views are detached by Obsidian; each view cleans up its own DOM and listeners.
	}

	async activate(): Promise<LumonView | null> {
		const { workspace } = this.app;
		let leaf = workspace.getLeavesOfType(VIEW_TYPE_LUMON)[0] ?? null;
		if (!leaf) {
			leaf = workspace.getLeaf("tab");
			await leaf.setViewState({ type: VIEW_TYPE_LUMON, active: true });
		}
		await workspace.revealLeaf(leaf);
		if (this.settings.collapseSidebar) workspace.leftSplit.collapse();
		return leaf.view instanceof LumonView ? leaf.view : null;
	}

	async loadSettings(): Promise<void> {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, (await this.loadData()) as Partial<LumonSettings> | null);
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
		for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_LUMON)) {
			if (leaf.view instanceof LumonView) leaf.view.applySettings();
		}
	}
}

class LumonSettingTab extends PluginSettingTab {
	private plugin: LumonPlugin;

	constructor(app: App, plugin: LumonPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		const s = this.plugin.settings;
		const save = (): void => void this.plugin.saveSettings();

		new Setting(containerEl).setName("Record order").setDesc("How records are arranged in the field.")
			.addDropdown((d) => d.addOption("name", "Name").addOption("modified", "Last modified (newest first)")
				.setValue(s.sort).onChange((v) => { s.sort = v as LumonSettings["sort"]; save(); }));
		new Setting(containerEl).setName("Open records").setDesc("Reuse an open editor tab (or split beside Lumon), or always open a new tab. Ctrl/Cmd-click always opens a new tab.")
			.addDropdown((d) => d.addOption("reuse", "Reuse editor / split").addOption("tab", "New tab")
				.setValue(s.openMode).onChange((v) => { s.openMode = v as LumonSettings["openMode"]; save(); }));
		new Setting(containerEl).setName("Trackpad scroll pans").setDesc("Two-finger scrolling pans the field; the mouse wheel and pinch always zoom. Turn off to make every scroll gesture zoom.")
			.addToggle((t) => t.setValue(s.trackpadPan).onChange((v) => { s.trackpadPan = v; save(); }));
		new Setting(containerEl).setName("Idle record drift").setDesc("A faint, slow motion on records. Respects the system reduced-motion setting.")
			.addToggle((t) => t.setValue(s.drift).onChange((v) => { s.drift = v; save(); }));
		new Setting(containerEl).setName("Open on startup")
			.addToggle((t) => t.setValue(s.openOnStartup).onChange((v) => { s.openOnStartup = v; save(); }));
		new Setting(containerEl).setName("Collapse left sidebar").setDesc("Obsidian does not let plugins replace the File Explorer, so Lumon can collapse the sidebar when it opens.")
			.addToggle((t) => t.setValue(s.collapseSidebar).onChange((v) => { s.collapseSidebar = v; save(); }));
	}
}
