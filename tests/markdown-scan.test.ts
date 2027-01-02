import assert from "node:assert/strict";
import { test } from "node:test";
import { scan } from "../src/transcript/markdown-stream";

/** The part that's finished, and the fence still open in the rest. */
function split(text: string): { done: string; fence: string | null } {
	const { end, fence } = scan(text, 0);
	return { done: text.slice(0, end), fence: fence === null ? null : text.slice(fence) };
}

test("a block is finished once the next one starts", () => {
	assert.deepEqual(split("one\n"), { done: "", fence: null });
	assert.deepEqual(split("one\n\n"), { done: "", fence: null });
	assert.deepEqual(split("one\n\ntwo"), { done: "one\n\n", fence: null });
});

test("indented text after a blank line stays with its list item", () => {
	assert.equal(split("- one\n\n  more").done, "");
});

test("blank lines in an open fence don't end a block", () => {
	assert.deepEqual(split("one\n\n```js\na\n\nb"), { done: "one\n\n", fence: "```js\na\n\nb" });
	assert.deepEqual(split("$$\na\n\nb"), { done: "", fence: "$$\na\n\nb" });
});

test("only a matching fence closes one, once its line is complete", () => {
	assert.equal(split("````\n```\n\nx").fence, "````\n```\n\nx");
	assert.equal(split("```\na\n```").fence, "```\na\n```");
	assert.deepEqual(split("```\na\n```\n\nnext"), { done: "```\na\n```\n\n", fence: null });
	assert.equal(split("$$x$$\n").fence, null);
});

test("streaming in any pieces never splits a code block", () => {
	const text = "# Title\n\nIntro\n\n```js\na\n\nb\n```\n\n- x\n- y\n\nEnd";
	const blocks: string[] = [];
	let stable = 0;
	for (let length = 1; length <= text.length; length++) {
		const { end } = scan(text.slice(0, length), stable);
		assert.ok(end >= stable);
		if (end > stable) blocks.push(text.slice(stable, end));
		stable = end;
	}
	assert.deepEqual(blocks, ["# Title\n\n", "Intro\n\n", "```js\na\n\nb\n```\n\n", "- x\n- y\n\n"]);
});
