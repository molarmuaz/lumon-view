import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

test("main.js loads under a stubbed `obsidian` and registers the view, commands and settings tab", async () => {
	execFileSync("node", ["scripts/build-offline.mjs"], { cwd: root, stdio: "ignore" });
	const calls: string[] = [];
	const Stub = class {};
	const fakeObsidian = {
		Plugin: class { app: any = { workspace: { onLayoutReady: (f: () => void) => calls.push("onLayoutReady") } };
			registerView(t: string) { calls.push(`registerView:${t}`); }
			addRibbonIcon() { calls.push("ribbon"); }
			addCommand(c: any) { calls.push(`command:${c.id}`); }
			addSettingTab() { calls.push("settingTab"); }
			async loadData() { return null; } async saveData() {} },
		ItemView: Stub, PluginSettingTab: Stub, Setting: Stub, Modal: Stub, FuzzySuggestModal: Stub, Menu: Stub,
		TFile: class {}, TFolder: class {}, Notice: Stub, Keymap: {}, Platform: {}, normalizePath: (s: string) => s, debounce: (f: any) => f,
	};
	{
		// Evaluate the bundle the way Obsidian does: as a CommonJS function body.
		const mod: { exports: any } = { exports: {} };
		const fn = new Function("module", "exports", "require", readFileSync(resolve(root, "main.js"), "utf8"));
		fn(mod, mod.exports, (r: string) => { if (r === "obsidian") return fakeObsidian; throw new Error(`unexpected require(${r})`); });
		const Plugin = mod.exports;
		const p = new Plugin();
		await p.onload();
		assert.ok(calls.includes("registerView:lumon-view"));
		assert.ok(calls.includes("command:open") && calls.includes("command:search"));
		assert.ok(calls.includes("settingTab") && calls.includes("ribbon"));
	}
});
