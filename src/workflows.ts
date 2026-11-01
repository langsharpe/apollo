import type { TFile } from "obsidian";
import { truncate } from "./format";
import { formatReference } from "./references";
import type { ReferenceFormat } from "./settings";

/** A saved prompt that runs on a note from its menus or its own command (WF-1). */
export interface Workflow {
	/** Stable across renames, so the workflow's command keeps its hotkey. */
	id: string;
	name: string;
	/** The prompt, optionally with `{{file}}` where a file's path goes. */
	prompt: string;
	/** Listed in the note's menus as well as the command palette (WF-3). */
	showInMenu: boolean;
	/** Sent as soon as it runs. Otherwise it waits in the new chat's input to be finished (WF-5). */
	send: boolean;
}

/** Where a workflow's prompt takes a file (WF-2). */
export const FILE_PLACEHOLDER = "{{file}}";

export function newWorkflow(): Workflow {
	return { id: crypto.randomUUID(), name: "", prompt: `Summarise ${FILE_PLACEHOLDER}`, showInMenu: true, send: true };
}

/** A workflow as saved, with missing fields filled in, such as one saved before they existed. */
export function loadWorkflow(saved: Partial<Workflow>): Workflow {
	return { ...newWorkflow(), name: "", prompt: "", ...saved };
}

/** The workflow's name as menus and commands show it. */
export function workflowName(workflow: Workflow): string {
	return workflow.name.trim() || "Untitled workflow";
}

/** The prompt on one short line, for lists. */
export function workflowPreview(workflow: Workflow): string {
	return truncate(workflow.prompt.trim().replace(/\s+/g, " "), 80);
}

export function usesFile(workflow: Workflow): boolean {
	return workflow.prompt.includes(FILE_PLACEHOLDER);
}

/** Workflows without a prompt have nothing to send. */
export function isRunnable(workflow: Workflow): boolean {
	return !!workflow.prompt.trim();
}

/**
 * The prompt with each `{{file}}` replaced by a reference to `file`, written
 * as the Reference format setting says. Nothing else is added, so a prompt
 * without `{{file}}` doesn't involve a file (WF-2).
 */
export function workflowPrompt(workflow: Workflow, file: TFile | null, format: ReferenceFormat): string {
	const prompt = workflow.prompt.trim();
	return file ? prompt.split(FILE_PLACEHOLDER).join(formatReference(file, format)) : prompt;
}
