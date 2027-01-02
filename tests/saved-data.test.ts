import assert from "node:assert/strict";
import { test } from "node:test";
import { loadChatState } from "../src/chat/chat-view";
import { loadSessionMeta } from "../src/sessions/sessions";
import { DEFAULT_SETTINGS, loadSettings, type ApolloSettings } from "../src/settings/settings";

test("no saved settings gives the defaults", () => {
	assert.deepEqual(loadSettings({}), DEFAULT_SETTINGS);
});

test("every setting survives a save and load", () => {
	// Typed in full, so a new setting has to be added here, which fails until loadSettings reads it.
	const settings: Required<ApolloSettings> = {
		cliPath: "/bin/claude",
		defaultPermissionMode: "plan",
		defaultModel: "sonnet",
		defaultEffort: "high",
		outputStyle: "Concise",
		openChatsIn: "tab",
		idleTimeoutMinutes: 0,
		obsidianTools: false,
		disabledObsidianTools: ["vault_move"],
		presentPlacement: "beside",
		presentFocus: true,
		autoPresent: true,
		showWork: true,
		icon: "sun",
		workflows: [{ id: "w", name: "W", prompt: "p", showInMenu: false, send: false }],
	};
	for (const key of Object.keys(settings) as (keyof ApolloSettings)[]) assert.notDeepEqual(settings[key], DEFAULT_SETTINGS[key], `${key} should differ from its default`);
	assert.deepEqual(loadSettings(JSON.parse(JSON.stringify(settings)) as Record<string, unknown>), settings);
});

test("invalid settings fall back to defaults, and unknown keys go", () => {
	const broken = {
		cliPath: 5,
		// Real in Claude Code, but Apollo doesn't offer it, so it mustn't come in through data.json.
		defaultPermissionMode: "bypassPermissions",
		defaultModel: "",
		defaultEffort: "toString",
		openChatsIn: null,
		idleTimeoutMinutes: -1,
		obsidianTools: "yes",
		disabledObsidianTools: { a: 1 },
		presentPlacement: "gone",
		icon: "constructor",
		workflows: [null, "x"],
		droppedSetting: true,
	};
	assert.deepEqual(loadSettings(broken), DEFAULT_SETTINGS);
});

test("chat state keeps what is valid", () => {
	assert.deepEqual(loadChatState({ sessionId: "s", title: "T", draft: "d", scroll: 5, mode: "plan", model: null, effort: null, outputStyle: "", showWork: null }), {
		sessionId: "s",
		title: "T",
		draft: "d",
		scroll: 5,
		mode: "plan",
		model: null,
		effort: null,
		outputStyle: "",
		showWork: null,
	});
	assert.deepEqual(loadChatState({ mode: "bypassPermissions", effort: "huge", model: 3, scroll: "a", sessionId: null, draft: "keep" }), { draft: "keep" });
	for (const saved of [null, undefined, [], "x"]) assert.deepEqual(loadChatState(saved), {});
});

test("session pins and forks", () => {
	assert.deepEqual(loadSessionMeta({ pinned: ["a", 1], forkedFrom: { b: "a", c: null } }), { pinned: ["a"], forkedFrom: { b: "a" } });
	assert.deepEqual(loadSessionMeta([]), { pinned: [], forkedFrom: {} });
});
