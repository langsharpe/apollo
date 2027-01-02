// Runs the unit tests (tests/*.test.ts) without Obsidian: bundles each with
// tests/obsidian-stub.ts in place of the `obsidian` module, which only exists
// inside the app, then runs them with Node's test runner.
import { spawnSync } from "node:child_process";
import { globSync, rmSync } from "node:fs";
import { join } from "node:path";
import esbuild from "esbuild";

const root = join(import.meta.dirname, "..");
// Inside node_modules, so the packages left external still resolve.
const outdir = join(root, "node_modules", ".cache", "apollo-tests");
rmSync(outdir, { recursive: true, force: true });

await esbuild.build({
	absWorkingDir: root,
	entryPoints: globSync("tests/*.test.ts", { cwd: root }),
	bundle: true,
	outdir,
	outExtension: { ".js": ".mjs" },
	format: "esm",
	platform: "node",
	target: "es2022",
	sourcemap: "inline",
	external: ["@anthropic-ai/claude-agent-sdk", "zod", "electron"],
	alias: { obsidian: "./tests/obsidian-stub.ts" },
});

const files = globSync("*.test.mjs", { cwd: outdir }).map((file) => join(outdir, file));
const { status } = spawnSync(process.execPath, ["--enable-source-maps", "--test", ...process.argv.slice(2), ...files], { stdio: "inherit", cwd: root });
process.exit(status ?? 1);
