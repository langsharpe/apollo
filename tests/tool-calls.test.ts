import assert from "node:assert/strict";
import { test } from "node:test";
import { progressText, shorten, summariseCalls, toolKind, toolSummary, vaultTool, type CallSummary, type Kind } from "../src/transcript/tool-calls";

const call = (kind: Kind, path: string | null = null, state: CallSummary["state"] = "done"): CallSummary => ({ kind, path, state });

test("summaries count distinct files and every command", () => {
	assert.equal(summariseCalls([call("read", "a"), call("read", "a"), call("read", "b"), call("command"), call("command")]), "Read 2 files, ran 2 commands");
	assert.equal(summariseCalls([call("read"), call("read")]), "Read 2 files");
	assert.equal(summariseCalls([call("search")], true), "Thought, 1 search");
	assert.equal(summariseCalls([]), "");
});

test("summaries tell running agents from finished ones", () => {
	assert.equal(summariseCalls([call("agent"), call("agent", null, "pending")]), "Ran 1 agent, running 1 agent");
});

test("unknown tools are 'other', including names every object has", () => {
	assert.equal(toolKind("Read"), "read");
	for (const name of ["Mystery", "constructor", "toString"]) assert.equal(toolKind(name), "other");
	assert.equal(summariseCalls([call("other")]), "Used 1 tool");
	assert.equal(summariseCalls([call("read", "a"), call("other")]), "Read 1 file, used 1 other tool");
	assert.equal(vaultTool("mcp__apollo__constructor"), undefined);
	assert.equal(vaultTool("vault_move"), undefined);
});

test("frontmatter with nothing to change only reads", () => {
	const readsOnly = vaultTool("mcp__apollo__vault_frontmatter")?.readsOnly;
	assert.equal(readsOnly?.({}), true);
	assert.equal(readsOnly?.({ remove: [] }), true);
	assert.equal(readsOnly?.({ remove: ["a"] }), false);
	assert.equal(readsOnly?.({ set: { a: 1 } }), false);
});

test("paths lose the vault prefix, and only that one", () => {
	assert.equal(shorten("/v/a.md", "/v", 50), "a.md");
	assert.equal(shorten("/v2/a.md", "/v", 50), "/v2/a.md");
	assert.equal(shorten("one\n  two", "/v", 50), "one two");
	assert.equal(progressText("edit", "Write", { file_path: "/v/a.md" }, "/v"), "Writing a.md");
	assert.equal(progressText("command", "Bash", { command: "ls", description: "List files" }, "/v"), "Running List files");
	assert.equal(progressText("read", "Read", {}, "/v"), "Reading");
	assert.equal(toolSummary({ other: 1 }, "/v"), "");
});
