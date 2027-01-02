import assert from "node:assert/strict";
import { test } from "node:test";
import { TFile, TFolder, type App } from "obsidian";
import { findLinks, findReferences, formatReference, formatSelection, isAbsolutePath, vaultRelative } from "../src/obsidian/references";

const VAULT = "/Users/me/Vault";

function at<T extends TFile | TFolder>(item: T, path: string): T {
	item.path = path;
	return item;
}

const items = [
	...["Notes/a.md", "My note.md", "todo.md", "v1.2.md"].map((path) => at(new TFile(), path)),
	...["Notes", "Big folder"].map((path) => at(new TFolder(), path)),
];
const app = { vault: { getAbstractFileByPath: (path: string) => items.find((i) => i.path === path) ?? null } } as unknown as App;

/** Each reference found, as the text it covers and what it points to. */
const found = (text: string) => findReferences(text, app, VAULT).map((r) => [text.slice(r.from, r.to), r.path, ...(r.line ? [r.line] : [])]);

test("paths relative to the vault", () => {
	assert.equal(vaultRelative(`${VAULT}/Notes/a.md`, VAULT), "Notes/a.md");
	assert.equal(vaultRelative(`${VAULT}/Notes/`, `${VAULT}/`), "Notes");
	assert.equal(vaultRelative(VAULT, VAULT), "");
	assert.equal(vaultRelative("file:///Users/me/Vault/My%20note.md", VAULT), "My note.md");
	assert.equal(vaultRelative(`${VAULT}/Notes/../todo.md`, VAULT), "todo.md");
});

test("paths outside the vault", () => {
	// A sibling folder whose name starts the same, and ways out through "..".
	for (const path of ["/Users/me/Vault2/a.md", "/etc/passwd", `${VAULT}/../secret.md`, `${VAULT}/Notes/../../secret.md`, "file:///Users/me/Vault/../x", "file://%zz"]) {
		assert.equal(vaultRelative(path, VAULT), null, path);
	}
});

test("absolute paths as pasted", () => {
	for (const text of ["/a/b", "~/a", "file:///a", " /a b.md "]) assert.ok(isAbsolutePath(text), text);
	for (const text of ["a/b", "~a", "/a\n/b", ""]) assert.ok(!isAbsolutePath(text), text);
});

test("references: mentions, quotes, bare paths and lines", () => {
	assert.deepEqual(found("See Notes/a.md."), [["Notes/a.md", "Notes/a.md"]]);
	assert.deepEqual(found("@todo.md, (Notes/a.md:L10-L24)"), [["@todo.md", "todo.md"], ["Notes/a.md:L10-L24", "Notes/a.md", 10]]);
	assert.deepEqual(found('read "My note.md" and @"Big folder/"'), [['"My note.md"', "My note.md"], ['@"Big folder/"', "Big folder"]]);
	assert.deepEqual(found(`${VAULT}/v1.2.md!`), [[`${VAULT}/v1.2.md`, "v1.2.md"]]);
});

test("text that isn't a reference", () => {
	// An ordinary word that names a folder, a file that doesn't exist, a file with a folder's slash, and a path inside a word.
	assert.deepEqual(found("Notes about missing.md and todo.md/ and xNotes/a.md"), []);
	assert.deepEqual(found("@Notes"), [["@Notes", "Notes"]]);
});

test("a reference written into a message is found again", () => {
	for (const item of items) assert.deepEqual(findReferences(`x ${formatReference(item)} y`, app, VAULT).map((r) => r.path), [item.path]);
});

test("selections quote each line", () => {
	assert.equal(formatSelection(at(new TFile(), "My note.md"), 3, 4, "one\ntwo\n"), '"My note.md":L3-L4\n> one\n> two\n');
	assert.equal(formatSelection(at(new TFile(), "a.md"), 3, 3, "one"), "a.md:L3\n> one\n");
});

test("links lose trailing punctuation but keep their own brackets", () => {
	const links = (text: string) => findLinks(text).map((l) => l.url ?? `[[${l.wikilink}]]`);
	assert.deepEqual(links("(see https://x.com/a)."), ["https://x.com/a"]);
	assert.deepEqual(links("https://en.wikipedia.org/wiki/A_(b), then"), ["https://en.wikipedia.org/wiki/A_(b)"]);
	assert.deepEqual(links("[[Note#Part|shown]] and [[ Other ]]"), ["[[Note#Part]]", "[[Other]]"]);
	assert.deepEqual(links("javascript:alert(1) [[]]"), []);
});
