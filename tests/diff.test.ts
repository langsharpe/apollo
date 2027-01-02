import assert from "node:assert/strict";
import { test } from "node:test";
import { diffLines, withContext, type DiffLine } from "../src/transcript/diff";

const SIGNS = { same: " ", add: "+", del: "-" };
const show = (lines: (DiffLine | null)[]) => lines.map((l) => (l ? SIGNS[l.kind] + l.text : "⋯"));
const side = (lines: DiffLine[], drop: DiffLine["kind"]) => lines.filter((l) => l.kind !== drop).map((l) => l.text).join("\n");

test("changes in the middle, and at either end", () => {
	assert.deepEqual(show(diffLines("a\nb\nc\n", "a\nB\nc\n")), [" a", "-b", "+B", " c"]);
	assert.deepEqual(show(diffLines("a\n", "a\nb\n")), [" a", "+b"]);
	assert.deepEqual(show(diffLines("a\nb", "b")), ["-a", " b"]);
});

test("new, emptied and unchanged files", () => {
	assert.deepEqual(show(diffLines("", "a\nb\n")), ["+a", "+b"]);
	assert.deepEqual(show(diffLines("a", "")), ["-a"]);
	assert.deepEqual(diffLines("", ""), []);
	assert.deepEqual(show(diffLines("a", "a")), [" a"]);
});

test("each side can be read back from the diff", () => {
	const pairs = [
		["x\ny\nz\ny\nx", "y\nx\nz\nz\ny"],
		["a\n\nb", "a\nb\n\nc"],
		["same\nsame\nsame", "same\nsame"],
	];
	for (const [before, after] of pairs) {
		const lines = diffLines(before, after);
		assert.equal(side(lines, "add"), before);
		assert.equal(side(lines, "del"), after);
	}
});

test("files too big to compare show as replaced, keeping the ends they share", () => {
	const big = (prefix: string) => ["head", ...Array.from({ length: 2100 }, (_, i) => `${prefix}${i}`), "tail"].join("\n");
	const [before, after] = [big("a"), big("b")];
	const lines = diffLines(before, after);
	assert.equal(lines[0].kind, "same");
	assert.equal(lines.at(-1)?.kind, "same");
	assert.equal(side(lines, "add"), before);
	assert.equal(side(lines, "del"), after);
});

test("context keeps lines near a change and marks each gap once", () => {
	const before = Array.from({ length: 12 }, (_, i) => String(i)).join("\n");
	assert.deepEqual(show(withContext(diffLines(before, before.replace("\n6\n", "\nsix\n")), 1)), ["⋯", " 5", "-6", "+six", " 7", "⋯"]);
	assert.deepEqual(withContext([]), []);
});
