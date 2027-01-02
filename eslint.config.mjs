import { defineConfig, globalIgnores } from "eslint/config";
import obsidianmd from "eslint-plugin-obsidianmd";

// The rules Obsidian's community directory review runs, so its findings show
// up here first. typescript-eslint can't run on TypeScript 7, so package.json
// installs TypeScript 6 as `typescript` for linting, and TypeScript 7 as
// `@typescript/native`, which provides the `tsc` that the build uses.
export default defineConfig([
	// Build output, and Node scripts that aren't part of the plugin.
	globalIgnores(["node_modules", "main.js", "esbuild.config.mjs", "eslint.config.mjs", "scripts", "tests"]),
	...obsidianmd.configs.recommended,
	{
		languageOptions: {
			parserOptions: {
				projectService: true,
				tsconfigRootDir: import.meta.dirname,
			},
		},
	},
	{
		rules: {
			// Out of date: Obsidian 1.16, the oldest Apollo supports, deprecates instanceOf() because plain
			// instanceof works across windows. Remove this once the plugin knows that.
			"obsidianmd/prefer-instanceof": "off",
		},
	},
]);
