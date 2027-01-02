import assert from "node:assert/strict";
import { test } from "node:test";
import { TFile } from "obsidian";
import { isRunnable, loadWorkflow, uniqueWorkflowNames, workflowPrompt } from "../src/settings/workflows";

const named = (...names: string[]) => uniqueWorkflowNames(names.map((name) => loadWorkflow({ name })));

test("saved workflows get what they lack, and keep their ID", () => {
	const loaded = loadWorkflow({ id: "w", name: 5, prompt: "p", send: "no" });
	assert.deepEqual(loaded, { id: "w", name: "", prompt: "p", showInMenu: true, send: true });
	assert.ok(loadWorkflow({}).id);
	assert.notEqual(loadWorkflow({}).id, loadWorkflow({ id: "" }).id);
});

test("repeated names are numbered without taking another's name", () => {
	assert.deepEqual(named("A", "B"), ["A", "B"]);
	assert.deepEqual(named("", " ", ""), ["Untitled workflow", "Untitled workflow 2", "Untitled workflow 3"]);
	assert.deepEqual(named("A", "A", "A 2"), ["A", "A 3", "A 2"]);
	const names = named("A 2", "A", "A 2", "A", "A 3");
	assert.equal(new Set(names).size, names.length);
});

test("prompts take the file everywhere it's asked for", () => {
	const file = new TFile();
	file.path = "My $& note.md";
	const workflow = loadWorkflow({ prompt: " Compare {{file}} with {{file}} " });
	assert.equal(workflowPrompt(workflow, file), 'Compare "My $& note.md" with "My $& note.md"');
	assert.equal(workflowPrompt(workflow, null), "Compare {{file}} with {{file}}");
	assert.ok(!isRunnable(loadWorkflow({ prompt: " \n" })));
});
