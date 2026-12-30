import type { TFile } from "obsidian";
import { truncate } from "../ui/format";
import { formatReference } from "../obsidian/references";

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

/** A workflow as saved, with missing or invalid fields filled in, such as one saved before they existed. */
export function loadWorkflow(saved: { [K in keyof Workflow]?: unknown }): Workflow {
	const { id, name, prompt, showInMenu, send } = saved;
	const blank = newWorkflow();
	return {
		id: typeof id === "string" && id ? id : blank.id,
		name: typeof name === "string" ? name : "",
		prompt: typeof prompt === "string" ? prompt : "",
		showInMenu: typeof showInMenu === "boolean" ? showInMenu : blank.showInMenu,
		send: typeof send === "boolean" ? send : blank.send,
	};
}

/** The workflow's name as menus and commands show it. */
export function workflowName(workflow: Workflow): string {
	return workflow.name.trim() || "Untitled workflow";
}

/**
 * Each workflow's name, numbered where an earlier one already has it
 * ("Untitled workflow 2"), because sibling settings pages need different names.
 */
export function uniqueWorkflowNames(workflows: Workflow[]): string[] {
	// Names in use as they are come first, so a number never takes one.
	const names = new Set(workflows.map(workflowName));
	const used = new Set<string>();
	return workflows.map((workflow) => {
		const name = workflowName(workflow);
		let unique = name;
		for (let n = 2; used.has(unique) || (unique !== name && names.has(unique)); n++) unique = `${name} ${n}`;
		used.add(unique);
		return unique;
	});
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
 * The prompt with each `{{file}}` replaced by a reference to `file`. Nothing else is added, so a prompt
 * without `{{file}}` doesn't involve a file (WF-2).
 */
export function workflowPrompt(workflow: Workflow, file: TFile | null): string {
	const prompt = workflow.prompt.trim();
	return file ? prompt.split(FILE_PLACEHOLDER).join(formatReference(file)) : prompt;
}
