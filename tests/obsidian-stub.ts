/**
 * Stands in for the `obsidian` module in unit tests, with only what the tested
 * code needs to load and run. Anything that draws or uses the app needs the
 * real thing, so the classes here are empty. A missing export fails the
 * test build by name; add it here.
 */

export class TAbstractFile {
	path = "";
}
export class TFile extends TAbstractFile {}
export class TFolder extends TAbstractFile {}

export class Events {
	private readonly handlers = new Map<string, (() => void)[]>();
	on(name: string, callback: () => void): object {
		this.handlers.set(name, [...(this.handlers.get(name) ?? []), callback]);
		return {};
	}
	trigger(name: string): void {
		for (const callback of this.handlers.get(name) ?? []) callback();
	}
}

export class Component {}
export class ExtraButtonComponent {}
export class FileSystemAdapter {}
export class FuzzySuggestModal {}
export class ItemView {}
export class MarkdownRenderer {}
export class MarkdownView {}
export class Menu {}
export class Modal {}
export class Notice {}
export class Plugin {}
export class PluginSettingTab {}
export class SearchComponent {}
export class Setting {}
export class SettingGroup {}
export class SettingPage {}
export class SuggestModal {}
export class View {}
export class WorkspaceTabs {}

export const Keymap = {};

/** Never runs the callback: tests call what they need directly. */
export function debounce(): () => void {
	return () => {};
}

export function normalizePath(path: string): string {
	return path.replace(/[\\/]+/g, "/").replace(/^\/+|\/+$/g, "") || "/";
}

/** Flat `key: value` lines only, which is all the tests' frontmatter uses. */
export function parseYaml(text: string): Record<string, string> {
	return Object.fromEntries(
		text.split("\n").map((line) => {
			const colon = line.indexOf(":");
			if (colon < 0) throw new Error(`Not "key: value": ${line}`);
			return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()];
		}),
	);
}

const unavailable = (name: string) => () => {
	throw new Error(`obsidian.${name} isn't available in unit tests`);
};
export const getAllTags = unavailable("getAllTags");
export const moment = unavailable("moment");
export const parseLinktext = unavailable("parseLinktext");
export const prepareFuzzySearch = unavailable("prepareFuzzySearch");
export const prepareSimpleSearch = unavailable("prepareSimpleSearch");
export const renderResults = unavailable("renderResults");
export const resolveSubpath = unavailable("resolveSubpath");
export const setIcon = unavailable("setIcon");
export const setTooltip = unavailable("setTooltip");
