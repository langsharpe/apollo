import { TFile, type App, type Component, type WorkspaceLeaf } from "obsidian";

/** The path of the file a leaf shows: from its view, or for a deferred tab from its saved state. */
export function leafFilePath(leaf: WorkspaceLeaf): string | undefined {
	const view = leaf.view as { file?: TFile | null };
	if (view.file instanceof TFile) return view.file.path;
	const saved = leaf.getViewState().state?.file;
	return typeof saved === "string" ? saved : undefined;
}

/** The files open in tabs, each once. Sidebar panels such as backlinks name a file too, but aren't open notes. */
export function openFiles(app: App): TFile[] {
	const files = new Set<TFile>();
	app.workspace.iterateAllLeaves((leaf) => {
		if (isInSidebar(app, leaf)) return;
		const path = leafFilePath(leaf);
		const file = path ? app.vault.getFileByPath(path) : null;
		if (file) files.add(file);
	});
	return [...files];
}

/** Whether the leaf is in the left or right sidebar. */
export function isInSidebar(app: App, leaf: WorkspaceLeaf): boolean {
	const root = leaf.getRoot();
	return root === app.workspace.leftSplit || root === app.workspace.rightSplit;
}

/**
 * Runs `callback` when the window showing `el` gets focus. A view opens in the main window even when it's bound for a
 * pop-out, and can be moved between windows later, so the listener moves with it.
 */
export function onWindowFocus(component: Component, el: HTMLElement, callback: () => void): void {
	let win = el.win;
	win.addEventListener("focus", callback);
	component.register(
		el.onWindowMigrated((next) => {
			win.removeEventListener("focus", callback);
			win = next;
			win.addEventListener("focus", callback);
		}),
	);
	component.register(() => win.removeEventListener("focus", callback));
}
