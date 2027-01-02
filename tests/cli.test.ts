import assert from "node:assert/strict";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { resolveShellEnv } from "../src/claude/cli";

// The lookup runs once per load, so this file has room for one case.
test("finds claude and PATH through a login shell that prints other things too", async (t) => {
	const dir = await mkdtemp(join(tmpdir(), "apollo-cli-"));
	const shell = process.env.SHELL;
	t.after(async () => {
		if (shell === undefined) delete process.env.SHELL;
		else process.env.SHELL = shell;
		await rm(dir, { recursive: true });
	});
	const claude = join(dir, "claude");
	const fakeShell = join(dir, "shell");
	await writeFile(claude, "#!/bin/sh\n");
	// Called as `shell -ilc <probe>`, with a PATH set up by its rc files.
	await writeFile(fakeShell, `#!/bin/sh\necho "Welcome!"\nPATH="${dir}:/usr/bin:/bin"\neval "$2"\necho "Bye"\n`);
	await chmod(claude, 0o755);
	await chmod(fakeShell, 0o755);
	process.env.SHELL = fakeShell;
	assert.deepEqual(await resolveShellEnv(), { path: `${dir}:/usr/bin:/bin`, claudePath: claude });
});
