import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import Module, { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";
import * as stub from "./obsidian-stub";

// Run from the repo's root by scripts/test.mjs.
const json = (path: string) => JSON.parse(readFileSync(path, "utf8"));

test("the version is the same everywhere", () => {
	const { version } = json("manifest.json");
	const lock = json("package-lock.json");
	assert.match(version, /^\d+\.\d+\.\d+$/);
	assert.deepEqual([json("package.json").version, lock.version, lock.packages[""].version], [version, version, version]);
	assert.ok(version in json("versions.json"), `versions.json has no entry for ${version}`);
});

test("Obsidian's typings match the oldest version Apollo supports", () => {
	// Not every Obsidian release has typings, so they can be older than the minimum, but never newer.
	const parts = (version: string) => version.split(".").map(Number);
	const typings = parts(json("package.json").devDependencies.obsidian), minimum = parts(json("manifest.json").minAppVersion);
	assert.ok([...typings, ...minimum].every(Number.isInteger), "both are exact versions");
	assert.deepEqual(typings.slice(0, 2), minimum.slice(0, 2));
	assert.ok(typings[2] <= minimum[2]);
});

test("styles mirror in a right-to-left interface", () => {
	const physical = readFileSync("styles.css", "utf8")
		.split("\n")
		.filter((line) => /^\s*((margin|padding|border)-(left|right)|left|right)\b.*:/.test(line));
	assert.deepEqual(physical, [], "use logical properties, such as margin-inline-start");
});

// Bundling the SDK needs workarounds (see esbuild.config.mjs) that can break when it updates.
test("the built main.js loads", { skip: existsSync("main.js") ? false : "run npm run build first" }, () => {
	const loader = Module as unknown as { _load(request: string, ...rest: unknown[]): unknown };
	const load = loader._load;
	loader._load = (request, ...rest) => (request === "obsidian" ? stub : load(request, ...rest));
	try {
		const plugin = createRequire(join(process.cwd(), "package.json"))("./main.js");
		assert.equal(typeof plugin.default?.prototype.onload, "function");
	} finally {
		loader._load = load;
	}
});
