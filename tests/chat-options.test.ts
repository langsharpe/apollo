import type { ModelInfo } from "@anthropic-ai/claude-agent-sdk";
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseApolloCommand } from "../src/chat/apollo-commands";
import { effortOptions, modelOptions, newChatConfig, parseEffortArg, parseModeArg, resolvedModelName } from "../src/chat/chat-options";
import { DEFAULT_SETTINGS } from "../src/settings/settings";

const models = [
	{ value: "default", displayName: "Default" },
	{ value: "opus", displayName: "Opus 9", resolvedModel: "claude-opus-9", supportedEffortLevels: ["low", "high"] },
	{ value: "haiku", displayName: "Haiku 9" },
	{ value: "claude-opus-8", displayName: "Opus 8" },
] as ModelInfo[];

test("model choices are the aliases, plus whatever the chat already uses", () => {
	assert.deepEqual(modelOptions(models, "opus"), { opus: "Opus 9", haiku: "Haiku 9" });
	assert.equal(modelOptions(models, "claude-opus-8")["claude-opus-8"], "Opus 8");
	assert.equal(modelOptions(models, "mystery").mystery, "mystery");
	assert.equal(modelOptions(models, null).default, "Default");
	// Adding to the built-in list mustn't leave the addition there for the next chat.
	assert.ok("mystery" in modelOptions([], "mystery"));
	assert.ok(!("mystery" in modelOptions([], "opus")));
});

test("effort choices follow the model", () => {
	assert.deepEqual(Object.keys(effortOptions(models, "opus", null)), ["default", "low", "high"]);
	assert.deepEqual(Object.keys(effortOptions(models, "claude-opus-9", "max")), ["default", "low", "high", "max"]);
	assert.deepEqual(effortOptions(models, "haiku", null), {});
	assert.equal(Object.keys(effortOptions([], "opus", null)).length, 6);
});

test("/mode and /effort arguments", () => {
	for (const arg of ["accept-edits", "Accept Edits", "acceptEdits", "accept"]) assert.equal(parseModeArg(arg), "acceptEdits");
	assert.equal(parseModeArg("ask"), "default");
	for (const arg of ["bypass", "bypassPermissions", ""]) assert.equal(parseModeArg(arg), null);
	assert.equal(parseEffortArg("XHIGH"), "xhigh");
	assert.equal(parseEffortArg("auto"), "default");
	assert.equal(parseEffortArg("huge"), undefined);
});

test("new chats and resolved models", () => {
	assert.deepEqual(newChatConfig(DEFAULT_SETTINGS), { permissionMode: "default", model: "opus", effort: null, outputStyle: "" });
	assert.equal(resolvedModelName(models, "opus"), "claude-opus-9");
	assert.equal(resolvedModelName(models, "mystery"), "mystery");
});

test("Apollo's own slash commands, and text that only looks like one", () => {
	assert.deepEqual(parseApolloCommand("/model  opus "), { name: "model", arg: "opus" });
	assert.deepEqual(parseApolloCommand("/new"), { name: "new", arg: "" });
	for (const text of ["/newer", "/news today", " /new", "say /new", "/review a.md"]) assert.equal(parseApolloCommand(text), null, text);
});
