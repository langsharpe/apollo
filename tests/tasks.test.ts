import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import assert from "node:assert/strict";
import { test } from "node:test";
import { AgentTasks } from "../src/transcript/tasks";

/** A system message with only the fields `AgentTasks` reads. */
const system = (subtype: string, fields: object) => ({ type: "system", subtype, ...fields }) as unknown as SDKMessage;
const started = (id: string, fields: object = {}) => system("task_started", { task_id: id, tool_use_id: `use-${id}`, description: id, ...fields });

function tasksAfter(...messages: SDKMessage[]): AgentTasks {
	const tasks = new AgentTasks();
	for (const msg of messages) tasks.ingest(msg);
	return tasks;
}
const ids = (tasks: AgentTasks) => tasks.list.map((t) => t.id);

test("shell commands and ambient tasks don't keep a chat working", () => {
	assert.deepEqual(ids(tasksAfter(started("a"), started("b", { task_type: "local_bash" }), started("c", { ambient: true }), started("d", { skip_transcript: true }))), ["a"]);
});

test("progress updates a task, ignoring its description repeated", () => {
	const progress = (description: string, tool_uses: number) => system("task_progress", { task_id: "a", description, usage: { tool_uses } });
	const task = tasksAfter(started("a"), progress("Reading x.md", 1), progress("a", 2), system("task_progress", { task_id: "gone", usage: {} })).byToolUse("use-a");
	assert.equal(task?.activity, "Reading x.md");
	assert.equal(task?.toolUses, 2);
});

test("a task ends when it completes, fails, is killed or reports back", () => {
	for (const status of ["completed", "failed", "killed"]) {
		assert.equal(tasksAfter(started("a"), system("task_updated", { task_id: "a", patch: { status } })).size, 0, status);
	}
	assert.equal(tasksAfter(started("a"), system("task_notification", { task_id: "a" })).size, 0);
	assert.equal(tasksAfter(started("a"), system("task_updated", { task_id: "a", patch: { status: "running" } })).size, 1);
});

test("the background list corrects missed starts and ends, and leaves foreground tasks", () => {
	const tasks = tasksAfter(
		started("front"),
		started("ended", { is_backgrounded: true }),
		system("background_tasks_changed", { tasks: [{ task_id: "missed", description: "m" }, { task_id: "shell", task_type: "local_bash" }] }),
	);
	assert.deepEqual(ids(tasks), ["front", "missed"]);
});

test("an idle session has no tasks left", () => {
	assert.equal(tasksAfter(started("a"), system("session_state_changed", { state: "running" })).size, 1);
	assert.equal(tasksAfter(started("a"), system("session_state_changed", { state: "idle" })).size, 0);
});
