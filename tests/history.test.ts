import assert from "node:assert/strict";
import { test } from "node:test";
import { contentBlocks, displayPrompt, INTERRUPTED, resultText, taskNotification, userPrompt } from "../src/transcript/transcript-history";

test("prompts show as you typed them", () => {
	assert.equal(displayPrompt("Hello <system-reminder>\nhidden\n</system-reminder>"), "Hello");
	assert.equal(displayPrompt("<command-message>x</command-message>\n<command-name>/review</command-name>\n<command-args> a.md </command-args>"), "/review a.md");
	assert.equal(displayPrompt("<command-name>review</command-name><command-args></command-args>"), "/review");
	assert.equal(displayPrompt(`${INTERRUPTED} for tool use`), INTERRUPTED);
	assert.equal(displayPrompt("<div>my own HTML</div>"), "<div>my own HTML</div>");
});

test("entries Claude Code adds aren't prompts", () => {
	for (const text of ["<local-command-stdout>x</local-command-stdout>", "<bash-input>ls</bash-input>", "<task-notification>x", "Caveat: The messages below were generated"]) {
		assert.equal(displayPrompt(text), "", text);
	}
});

test("switching model or effort isn't a prompt", () => {
	const saved = (name: string) => `<command-name>/${name}</command-name>\n            <command-message>${name}</command-message>\n            <command-args>sonnet</command-args>`;
	assert.equal(displayPrompt(saved("model")), "");
	assert.equal(displayPrompt(saved("effort")), "");
	assert.equal(displayPrompt(saved("model-notes")), "/model-notes sonnet");
});

test("message content in each stored shape", () => {
	assert.equal(userPrompt({ content: "plain" }), "plain");
	assert.equal(userPrompt({ content: [{ type: "text", text: "a" }, { type: "tool_result", content: "no" }, { type: "text", text: "b" }] }), "a\n\nb");
	for (const message of [null, undefined, {}, { content: 5 }]) assert.deepEqual(contentBlocks(message), []);
	assert.equal(resultText([{ type: "text", text: "a" }, { type: "image" }, { type: "text", text: "b" }]), "a\nb");
	assert.equal(resultText(undefined), "");
});

test("background task reports", () => {
	const report = "<task-notification>\n<tool-use-id>t1</tool-use-id>\n<status>completed</status>\n<tool_uses>2</tool_uses>\n<duration_ms>65000</duration_ms>\n</task-notification>";
	assert.deepEqual(taskNotification(report), { toolUseId: "t1", status: "completed", totals: "2 tools · 1m 05s" });
	assert.equal(taskNotification("about <task-notification>"), null);
});
