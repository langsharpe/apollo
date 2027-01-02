import type { SlashCommand } from "@anthropic-ai/claude-agent-sdk";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { CommandCatalogue, sourceLabel } from "../src/chat/catalogue";

let dir = "";
let vault = "";
const home = process.env.HOME;
const open: CommandCatalogue[] = [];

async function write(path: string, text: string): Promise<void> {
	await mkdir(dirname(path), { recursive: true });
	await writeFile(path, text);
}

before(async () => {
	dir = await mkdtemp(join(tmpdir(), "apollo-catalogue-"));
	vault = join(dir, "vault");
	const user = join(dir, "home", ".claude");
	const plugin = join(dir, "plugin");
	// The catalogue also reads ~/.claude, so the tests have their own.
	process.env.HOME = join(dir, "home");
	await Promise.all([
		write(join(vault, ".claude/skills/tidy/SKILL.md"), "---\nname: tidy-up\ndescription: Tidies notes\nargument-hint: [file]\n---\nBody"),
		write(join(vault, ".claude/skills/both/SKILL.md"), "Vault's"),
		write(join(vault, ".claude/commands/group/nested.md"), "\n# First line\nmore"),
		write(join(vault, ".claude/commands/broken.md"), "---\nnot yaml\n---\nStill listed"),
		write(join(vault, ".claude/commands/new.md"), "Clashes with Apollo's"),
		write(join(vault, ".claude/skills/empty/notes.md"), "No SKILL.md"),
		write(join(user, "skills/both/SKILL.md"), "User's"),
		write(join(user, "settings.json"), JSON.stringify({ enabledPlugins: { "on@m": true, "off@m": true } })),
		write(join(vault, ".claude/settings.json"), JSON.stringify({ enabledPlugins: { "off@m": false } })),
		write(join(user, "plugins/installed_plugins.json"), JSON.stringify({ plugins: { "on@m": [{ installPath: plugin }], "off@m": [{ installPath: plugin }] } })),
		write(join(plugin, ".claude-plugin/plugin.json"), JSON.stringify({ name: "tools" })),
		write(join(plugin, "commands/go.md"), "Goes"),
	]);
});

after(async () => {
	for (const catalogue of open) catalogue.close();
	if (home === undefined) delete process.env.HOME;
	else process.env.HOME = home;
	await rm(dir, { recursive: true });
});

async function scanned(): Promise<CommandCatalogue> {
	const catalogue = new CommandCatalogue(() => vault, {}, () => {});
	open.push(catalogue);
	await catalogue.scan();
	return catalogue;
}
const command = (name: string, description = "", fields: Partial<SlashCommand> = {}) => ({ name, description, argumentHint: "", ...fields }) as SlashCommand;

test("scans skills, commands and enabled plugins", async () => {
	const catalogue = await scanned();
	const tidy = catalogue.get("tidy-up");
	assert.deepEqual([tidy?.description, tidy?.argumentHint, tidy?.source], ["Tidies notes", "[file]", "project"]);
	assert.equal(catalogue.get("group:nested")?.description, "First line");
	assert.equal(catalogue.get("broken")?.description, "Still listed");
	const plugin = catalogue.get("tools:go");
	assert.equal(plugin && sourceLabel(plugin), "tools");
	assert.equal(catalogue.get("empty"), undefined);
});

test("Apollo's own commands win, and each name is offered once", async () => {
	const catalogue = await scanned();
	assert.equal(catalogue.get("new")?.source, "apollo");
	const names = catalogue.entries().map((e) => e.name);
	assert.equal(new Set(names).size, names.length);
});

test("marks what Claude Code shadowed or didn't load", async () => {
	const catalogue = await scanned();
	// Reported after the files were written, or they'd count as new.
	await new Promise((resolve) => setTimeout(resolve, 5));
	catalogue.reconcile({ commands: [command("both", "User's (user)"), command("tidy-up", "Tidies notes (project)")] });
	const both = catalogue.entries().filter((e) => e.name === "both");
	assert.deepEqual(both.map((e) => [e.source, e.unavailable]), [["project", "Shadowed by the user skill of the same name"], ["user", undefined]]);
	assert.equal(catalogue.get("both")?.source, "user");
	assert.equal(catalogue.entries().find((e) => e.name === "broken")?.unavailable, "Claude Code didn't load this");
	assert.equal(catalogue.get("tidy-up")?.unavailable, undefined);
});

test("adds what only Claude Code knows, without terminal-only commands", async () => {
	const catalogue = await scanned();
	catalogue.reconcile({
		commands: [
			command("compact", "Compacts", { builtin: true }),
			command("login", "Signs in", { builtin: true }),
			command("tui", "", { builtin: true }),
			command("srv:ask (MCP)", "Asks"),
			command("synced", "From the web (claude.ai sync)"),
		],
		terminal: ["tui"],
	});
	const entry = (name: string) => catalogue.get(name);
	assert.equal(entry("compact")?.kind, "builtin");
	assert.equal(entry("login"), undefined);
	assert.equal(entry("tui"), undefined);
	assert.equal(entry("srv:ask (MCP)")?.kind, "mcp-prompt");
	assert.deepEqual([entry("synced")?.source, entry("synced")?.kind, entry("synced")?.description], ["claude-ai", "skill", "From the web"]);
});

test("the cache gives the same menu before any scan", async () => {
	const first = await scanned();
	first.reconcile({ commands: [command("compact", "Compacts", { builtin: true })] });
	const second = new CommandCatalogue(() => vault, JSON.parse(JSON.stringify(first.toCache())), () => {});
	assert.deepEqual(second.entries(), first.entries());
});
