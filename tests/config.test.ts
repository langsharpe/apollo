import assert from "node:assert/strict";
import { test } from "node:test";
import { buildOptions, type ChatState } from "../src/claude/config";
import { DEFAULT_SETTINGS } from "../src/settings/settings";

const env = { path: "/shell/bin", claudePath: "/found/claude" };

function options(chat: Partial<ChatState> = {}, settings = {}) {
	return buildOptions({ ...DEFAULT_SETTINGS, ...settings }, env, "/vault", {
		permissionMode: "default",
		model: null,
		effort: null,
		outputStyle: "",
		sessionId: null,
		abort: new AbortController(),
		onPermissionRequest: () => Promise.resolve({ behavior: "deny", message: "" }),
		beforeWrite: () => {},
		vaultTools: null,
		...chat,
	});
}

test("a plain chat leaves Claude Code's own defaults alone", () => {
	const o = options();
	assert.equal(o.cwd, "/vault");
	assert.equal(o.env?.PATH, "/shell/bin");
	assert.deepEqual(o.systemPrompt, { type: "preset", preset: "claude_code" });
	assert.deepEqual(o.settingSources, ["user", "project", "local"]);
	for (const key of ["model", "effort", "resume", "settings", "mcpServers", "allowedTools"]) assert.ok(!(key in o), key);
});

test("every tool call that needs approval reaches the chat", () => {
	const onPermissionRequest = () => Promise.resolve({ behavior: "deny" as const, message: "" });
	const o = options({ onPermissionRequest, permissionMode: "plan" });
	assert.equal(o.canUseTool, onPermissionRequest);
	assert.equal(o.permissionMode, "plan");
	assert.ok(!o.allowDangerouslySkipPermissions);
});

test("a chat's choices are passed on", () => {
	const o = options({ model: "opus", effort: "high", sessionId: "s", outputStyle: "Concise" });
	assert.equal(o.model, "opus");
	assert.equal(o.effort, "high");
	assert.equal(o.resume, "s");
	assert.deepEqual(o.settings, { outputStyle: "Concise" });
});

test("the path in settings wins over the one found, and having neither is an error", () => {
	assert.equal(options().pathToClaudeCodeExecutable, "/found/claude");
	assert.equal(options({}, { cliPath: "/mine/claude" }).pathToClaudeCodeExecutable, "/mine/claude");
	assert.throws(() => buildOptions(DEFAULT_SETTINGS, { path: "", claudePath: null }, "/vault", {} as ChatState), /not found/);
});
