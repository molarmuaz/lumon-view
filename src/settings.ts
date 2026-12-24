export interface LumonSettings {
	sort: "name" | "modified";
	openOnStartup: boolean;
	collapseSidebar: boolean;
	openMode: "reuse" | "tab";
	trackpadPan: boolean;
	drift: boolean;
}

export const DEFAULT_SETTINGS: LumonSettings = {
	sort: "name",
	openOnStartup: true,
	collapseSidebar: true,
	openMode: "reuse",
	trackpadPan: false,
	drift: true,
};
