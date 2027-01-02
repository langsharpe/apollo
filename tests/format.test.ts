import assert from "node:assert/strict";
import { test } from "node:test";
import { agentTotals, formatDuration, isRecord, plural, strings, truncate } from "../src/ui/format";

test("durations", () => {
	const cases: [number, string][] = [[-5, "0s"], [999, "0s"], [59_999, "59s"], [60_000, "1m 00s"], [65_000, "1m 05s"], [3_600_000, "1h 00m"], [3_725_000, "1h 02m"]];
	for (const [ms, text] of cases) assert.equal(formatDuration(ms), text);
});

test("plurals and truncation", () => {
	assert.equal(plural(1, "note"), "1 note");
	assert.equal(plural(0, "note"), "0 notes");
	assert.equal(plural(2, "search", "searches"), "2 searches");
	assert.equal(truncate("12345", 5), "12345");
	assert.equal(truncate("123456", 5), "1234…");
});

test("agent totals leave out what is zero", () => {
	assert.equal(agentTotals(5, 30_000), "5 tools · 30s");
	assert.equal(agentTotals(0, 30_000), "30s");
	assert.equal(agentTotals(0, 0), "");
});

test("reading saved data of uncertain shape", () => {
	assert.ok(isRecord({}));
	for (const value of [null, [], "x", 1, undefined]) assert.ok(!isRecord(value));
	assert.deepEqual(strings(["a", 1, null, "b"]), ["a", "b"]);
	assert.deepEqual(strings({ 0: "a" }), []);
});
