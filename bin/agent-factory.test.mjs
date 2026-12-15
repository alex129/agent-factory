import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { parse as parseYaml } from "yaml";
import {
	CLI_FILE,
	createPackageCopy,
	createProject,
	createProjectWithoutCore,
	createTempDir,
	disposeFixtureProjects,
	FIXTURE_DIR,
	gitInit,
	PACKAGE_DIR,
	runCli,
} from "../scripts/fixture-project.mjs";
import { build, check, latestTag, main, update } from "./agent-factory.mjs";

after(disposeFixtureProjects);

const README_TEXT = "# README copied from the package\n\nUnique marker 7f3a.\n";

function readText(root, relativePath) {
	return readFileSync(join(root, relativePath), "utf8");
}

function filesUnder(dir) {
	return readdirSync(dir, { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile())
		.map((entry) => join(entry.parentPath, entry.name));
}

describe("update --from", () => {
	test("should write the core with the package README into .agent-factory/core", async () => {
		const from = createPackageCopy(README_TEXT);
		const root = createTempDir("af-update");
		gitInit(root);
		await update({ projectRoot: root, from });
		assert.ok(existsSync(join(root, ".agent-factory", "core", "roles.yaml")));
		assert.equal(readText(root, ".agent-factory/core/README.md"), README_TEXT);
	});

	test("should write the bundled entry points into .agent-factory/bin", async () => {
		const root = createTempDir("af-update-bin");
		gitInit(root);
		await update({ projectRoot: root, from: PACKAGE_DIR });
		for (const entry of [
			"ctx.mjs",
			"run-metrics.mjs",
			"build.mjs",
			"check.mjs",
		]) {
			assert.ok(
				existsSync(join(root, ".agent-factory", "bin", entry)),
				`${entry} missing`,
			);
		}
	});

	test("should write core.sha256 and set the version to local", async () => {
		const root = createTempDir("af-update-meta");
		gitInit(root);
		await update({ projectRoot: root, from: PACKAGE_DIR });
		assert.ok(readText(root, ".agent-factory/core.sha256").trim().length > 0);
		assert.equal(readText(root, ".agent-factory/version").trim(), "local");
	});

	test("should run through the command line from a subdirectory of the project", () => {
		const root = createProjectWithoutCore();
		const nested = join(root, "apps", "web");
		mkdirSync(nested, { recursive: true });
		const result = runCli(["update", "--from", PACKAGE_DIR], nested);
		assert.equal(result.status, 0, result.stderr);
		assert.ok(existsSync(join(root, ".agent-factory", "core", "roles.yaml")));
		assert.ok(!existsSync(join(nested, ".agent-factory")));
	});

	test("should write the core and the version when the command line runs through a symlinked bin", () => {
		const root = createProjectWithoutCore();
		const binDir = join(root, "node_modules", ".bin");
		mkdirSync(binDir, { recursive: true });
		const link = join(binDir, "agent-factory");
		symlinkSync(CLI_FILE, link);
		const result = spawnSync(
			process.execPath,
			[link, "update", "--from", PACKAGE_DIR],
			{ cwd: root, encoding: "utf8" },
		);
		assert.equal(result.status, 0, result.stderr);
		assert.ok(existsSync(join(root, ".agent-factory", "core", "roles.yaml")));
		assert.equal(readText(root, ".agent-factory/version").trim(), "local");
	});
});

describe("update --from with templates", () => {
	async function updateFromPackageWithTemplates() {
		const from = createPackageCopy();
		const template = join(from, "templates", "ts-demo");
		mkdirSync(join(template, "docs"), { recursive: true });
		writeFileSync(
			join(template, "docs", "conventions.md"),
			"# Demo conventions\n",
		);
		writeFileSync(join(template, "biome.json"), "{}\n");
		writeFileSync(join(template, "templates.test.mjs"), "export {};\n");
		const root = createTempDir("af-update-templates");
		gitInit(root);
		await update({ projectRoot: root, from });
		return root;
	}

	test("should copy the templates into .agent-factory/core/templates when the source package has them", async () => {
		const root = await updateFromPackageWithTemplates();
		assert.equal(
			readText(
				root,
				".agent-factory/core/templates/ts-demo/docs/conventions.md",
			),
			"# Demo conventions\n",
		);
		assert.equal(
			readText(root, ".agent-factory/core/templates/ts-demo/biome.json"),
			"{}\n",
		);
	});

	test("should leave the test files under templates out of .agent-factory/core", async () => {
		const root = await updateFromPackageWithTemplates();
		assert.ok(
			existsSync(join(root, ".agent-factory", "core", "templates", "ts-demo")),
		);
		const copied = filesUnder(join(root, ".agent-factory", "core")).filter(
			(file) => file.endsWith(".test.mjs"),
		);
		assert.deepEqual(copied, []);
	});

	test("should list the copied templates in core.sha256", async () => {
		const root = await updateFromPackageWithTemplates();
		const manifest = readText(root, ".agent-factory/core.sha256");
		assert.match(
			manifest,
			/^[0-9a-f]{64} {2}templates\/ts-demo\/docs\/conventions\.md$/m,
		);
		assert.doesNotMatch(manifest, /\.test\.mjs/);
	});
});

describe("build", () => {
	test("should keep .agent-factory/core, .agent-factory/bin and core.sha256", async () => {
		const root = await createProject();
		const before = filesUnder(join(root, ".agent-factory", "core")).length;
		build({ projectRoot: root });
		assert.equal(
			filesUnder(join(root, ".agent-factory", "core")).length,
			before,
		);
		assert.ok(existsSync(join(root, ".agent-factory", "bin")));
		assert.ok(existsSync(join(root, ".agent-factory", "core.sha256")));
		assert.ok(existsSync(join(root, ".agent-factory", "version")));
	});

	test("should find the project root from a subdirectory with git rev-parse --show-toplevel", async () => {
		const root = await createProject();
		const nested = join(root, "apps", "api");
		await main(["build"], nested);
		assert.ok(existsSync(join(root, "CLAUDE.md")));
		assert.ok(!existsSync(join(nested, "CLAUDE.md")));
	});
});

describe("check", () => {
	test("should pass when .agent-factory/core matches core.sha256", async () => {
		const root = await createProject();
		build({ projectRoot: root });
		await assert.doesNotReject(async () => check({ projectRoot: root }));
	});

	test("should fail when a file under .agent-factory/core differs from core.sha256", async () => {
		const root = await createProject();
		build({ projectRoot: root });
		const file = join(root, ".agent-factory", "core", "roles.yaml");
		writeFileSync(file, `${readFileSync(file, "utf8")}\n# tampered\n`);
		await assert.rejects(
			async () => check({ projectRoot: root }),
			/core\.sha256|roles\.yaml/,
		);
	});

	test("should fail when a file was added under .agent-factory/core", async () => {
		const root = await createProject();
		build({ projectRoot: root });
		writeFileSync(join(root, ".agent-factory", "core", "extra.md"), "extra\n");
		await assert.rejects(
			async () => check({ projectRoot: root }),
			/core\.sha256|extra\.md/,
		);
	});
});

describe("init without a binding", () => {
	async function initProject(seed) {
		const root = createTempDir("af-init");
		gitInit(root);
		seed?.(root);
		const result = runCli(["init", "--from", PACKAGE_DIR], root);
		assert.equal(result.status, 0, result.stderr);
		return { root, result };
	}

	function seedPrevious(root) {
		writeFileSync(join(root, "CLAUDE.md"), "previous claude instructions\n");
		writeFileSync(join(root, "AGENTS.md"), "previous agents instructions\n");
		mkdirSync(join(root, ".claude"), { recursive: true });
		writeFileSync(
			join(root, ".claude", "settings.json"),
			'{"previous":true}\n',
		);
		mkdirSync(join(root, ".codex"), { recursive: true });
		writeFileSync(join(root, ".codex", "config.toml"), "previous = true\n");
	}

	test("should copy the fixture harness template with role_skills removed", async () => {
		const { root, result } = await initProject();
		assert.equal(result.status, 0, result.stderr);
		const binding = parseYaml(readText(root, "harness/project.yaml"));
		assert.equal(binding.role_skills, undefined);
		assert.equal(binding.product.name, "Stockroom");
		assert.ok(existsSync(join(root, "harness", "instructions.md")));
	});

	test("should empty every role_batch_skills list keeping its keys", async () => {
		const { root } = await initProject();
		const fixture = parseYaml(
			readFileSync(join(FIXTURE_DIR, "harness", "project.yaml"), "utf8"),
		);
		const binding = parseYaml(readText(root, "harness/project.yaml"));
		assert.deepEqual(
			Object.keys(binding.role_batch_skills),
			Object.keys(fixture.role_batch_skills),
		);
		for (const [role, batches] of Object.entries(binding.role_batch_skills)) {
			assert.deepEqual(
				Object.keys(batches),
				Object.keys(fixture.role_batch_skills[role]),
			);
			for (const [batch, skills] of Object.entries(batches))
				assert.deepEqual(skills, [], `${role}.${batch}`);
		}
	});

	test("should set rules_app to false in every environment", async () => {
		const { root } = await initProject();
		const binding = parseYaml(readText(root, "harness/project.yaml"));
		assert.ok(binding.environments.length > 0);
		for (const environment of binding.environments)
			assert.equal(environment.rules_app, false, environment.id);
	});

	test("should copy none of the fixture skills", async () => {
		const { root } = await initProject();
		for (const skill of [
			"api-handlers",
			"shared-schemas",
			"test-impact",
			"web-views",
		]) {
			assert.ok(!existsSync(join(root, ".agents", "skills", skill)), skill);
		}
	});

	test("should run the build without creating apps", async () => {
		const { root } = await initProject();
		assert.ok(existsSync(join(root, "CLAUDE.md")));
		assert.ok(existsSync(join(root, ".claude", "settings.json")));
		assert.ok(!existsSync(join(root, "apps")));
	});

	test("should print a line telling to run /setup", async () => {
		const { result } = await initProject();
		assert.match(result.stdout, /\/setup/);
	});

	test("should copy the pre-existing instructions and provider folders into .agent-factory/previous with their paths", async () => {
		const { root } = await initProject(seedPrevious);
		assert.equal(
			readText(root, ".agent-factory/previous/CLAUDE.md"),
			"previous claude instructions\n",
		);
		assert.equal(
			readText(root, ".agent-factory/previous/AGENTS.md"),
			"previous agents instructions\n",
		);
		assert.equal(
			readText(root, ".agent-factory/previous/.claude/settings.json"),
			'{"previous":true}\n',
		);
		assert.equal(
			readText(root, ".agent-factory/previous/.codex/config.toml"),
			"previous = true\n",
		);
	});

	test("should copy a pre-existing apps/*/AGENTS.md into .agent-factory/previous with its path", async () => {
		const { root } = await initProject((seeded) => {
			mkdirSync(join(seeded, "apps", "web"), { recursive: true });
			writeFileSync(
				join(seeded, "apps", "web", "AGENTS.md"),
				"previous web rules\n",
			);
		});
		assert.equal(
			readText(root, ".agent-factory/previous/apps/web/AGENTS.md"),
			"previous web rules\n",
		);
	});
});

const REPOSITORY_URL = "git+https://github.com/alex129/agent-factory.git";

function git(cwd, args) {
	const result = spawnSync(
		"git",
		["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args],
		{
			cwd,
			encoding: "utf8",
		},
	);
	assert.equal(result.status, 0, result.stderr);
}

function createTaggedRepository(tags) {
	const root = createTempDir("af-tags");
	gitInit(root);
	writeFileSync(join(root, "file.txt"), "content\n");
	git(root, ["add", "."]);
	git(root, ["commit", "--quiet", "-m", "initial"]);
	for (const tag of tags) git(root, ["tag", tag]);
	return `file://${root}`;
}

function recordingRun(result = { status: 0 }) {
	const calls = [];
	const run = (command, args, options) => {
		calls.push({ command, args, options });
		return result;
	};
	return { calls, run };
}

describe("latestTag", () => {
	test("should return the highest vX.Y.Z tag when the repository has release, prerelease and other tags", () => {
		const url = createTaggedRepository([
			"v1.9.0",
			"v2.0.9",
			"v2.0.10",
			"v2.1.0-beta.1",
			"other",
		]);
		assert.equal(latestTag(url, spawnSync), "v2.0.10");
	});

	test("should throw cannot read release tags when the repository has no v tag", () => {
		const url = createTaggedRepository(["other"]);
		assert.throws(
			() => latestTag(url, spawnSync),
			new RegExp(`cannot read release tags from ${url}`),
		);
	});

	test("should query the url without the git+ prefix and disable the credential prompt when it lists the tags", () => {
		const { calls, run } = recordingRun({
			status: 0,
			stdout: "sha\trefs/tags/v1.0.0\n",
		});
		assert.equal(latestTag("git+https://example/x.git", run), "v1.0.0");
		assert.equal(calls.length, 1);
		assert.equal(calls[0].command, "git");
		assert.ok(calls[0].args.includes("https://example/x.git"));
		assert.ok(!calls[0].args.some((arg) => arg.startsWith("git+")));
		assert.equal(calls[0].options.env.GIT_TERMINAL_PROMPT, "0");
	});

	test("should name the url without the git+ prefix when the listing fails", () => {
		const { run } = recordingRun({ status: 128, stdout: "" });
		assert.throws(
			() => latestTag("git+https://example/x.git", run),
			(error) =>
				error.message === "cannot read release tags from https://example/x.git",
		);
	});

	test("should throw cannot read release tags when the repository does not exist", () => {
		const url = `file://${join(createTempDir("af-missing"), "absent")}`;
		assert.throws(
			() => latestTag(url, spawnSync),
			new RegExp(`cannot read release tags from ${url}`),
		);
	});
});

describe("main install of a release tag", () => {
	test("should relaunch npx with the repository url, the tag and AGENT_FACTORY_TAG when update gets a tag", async () => {
		const root = createProjectWithoutCore();
		const { calls, run } = recordingRun();
		await main(["update", "v9.9.9"], root, { env: {}, run });
		assert.equal(calls.length, 1);
		assert.equal(calls[0].command, "npx");
		assert.deepEqual(calls[0].args, [
			"--yes",
			`${REPOSITORY_URL}#v9.9.9`,
			"update",
			"v9.9.9",
		]);
		assert.equal(calls[0].options.env.AGENT_FACTORY_TAG, "v9.9.9");
		assert.ok(!existsSync(join(root, ".agent-factory")));
	});

	test("should relaunch npx with the latest tag when update gets no tag", async () => {
		const root = createProjectWithoutCore();
		const calls = [];
		const run = (command, args, options) => {
			calls.push({ command, args, options });
			if (command === "git")
				return {
					status: 0,
					stdout: "sha1\trefs/tags/v2.0.1\nsha2\trefs/tags/v2.0.0\n",
				};
			return { status: 0 };
		};
		await main(["update"], root, { env: {}, run });
		const relaunches = calls.filter((call) => call.command === "npx");
		assert.equal(relaunches.length, 1);
		assert.deepEqual(relaunches[0].args, [
			"--yes",
			`${REPOSITORY_URL}#v2.0.1`,
			"update",
			"v2.0.1",
		]);
		assert.equal(relaunches[0].options.env.AGENT_FACTORY_TAG, "v2.0.1");
		assert.ok(
			calls[0].args.includes("https://github.com/alex129/agent-factory.git"),
		);
	});

	test("should relaunch npx with init when init gets a tag", async () => {
		const root = createProjectWithoutCore();
		const { calls, run } = recordingRun();
		await main(["init", "v9.9.9"], root, { env: {}, run });
		assert.equal(calls.length, 1);
		assert.equal(calls[0].command, "npx");
		assert.deepEqual(calls[0].args, [
			"--yes",
			`${REPOSITORY_URL}#v9.9.9`,
			"init",
			"v9.9.9",
		]);
		assert.equal(calls[0].options.env.AGENT_FACTORY_TAG, "v9.9.9");
		assert.ok(!existsSync(join(root, ".agent-factory")));
	});

	test("should not relaunch and write the tag as version when AGENT_FACTORY_TAG equals the tag", async () => {
		const root = createProjectWithoutCore();
		const { calls, run } = recordingRun();
		await main(["update", "v9.9.9"], root, {
			env: { AGENT_FACTORY_TAG: "v9.9.9" },
			run,
		});
		assert.equal(calls.length, 0);
		assert.equal(readText(root, ".agent-factory/version").trim(), "v9.9.9");
	});

	test("should set exit code 1 when the relaunch fails to spawn", async () => {
		const root = createProjectWithoutCore();
		const { run } = recordingRun({
			status: null,
			error: new Error("spawn npx ENOENT"),
		});
		const previous = process.exitCode;
		try {
			await main(["update", "v9.9.9"], root, { env: {}, run });
			assert.equal(process.exitCode, 1);
		} finally {
			process.exitCode = previous;
		}
	});
});

describe("update command line", () => {
	test("should build and check the project when update --from runs in a project with a binding", () => {
		const root = createProjectWithoutCore();
		const result = runCli(["update", "--from", PACKAGE_DIR], root);
		assert.equal(result.status, 0, result.stderr);
		assert.ok(existsSync(join(root, ".agent-factory", "core", "roles.yaml")));
		assert.ok(existsSync(join(root, "CLAUDE.md")));
		assert.ok(existsSync(join(root, ".claude", "settings.json")));
	});

	test("should exit 1 and report the check problems when the installed core fails the check after update --from", () => {
		const from = createPackageCopy();
		const leader = join(from, "roles", "leader.md");
		writeFileSync(
			leader,
			`${readFileSync(leader, "utf8")}\nStockroom is named here.\n`,
		);
		const root = createProjectWithoutCore();
		const result = runCli(["update", "--from", from], root);
		assert.equal(result.status, 1, result.stdout);
		assert.match(result.stderr, /Stockroom|project term/);
	});
});

describe("init with a binding", () => {
	async function initWithBinding() {
		const root = createProjectWithoutCore();
		const before = readText(root, "harness/project.yaml");
		writeFileSync(join(root, "CLAUDE.md"), "existing claude instructions\n");
		const result = runCli(["init", "--from", PACKAGE_DIR], root);
		assert.equal(result.status, 0, result.stderr);
		return { root, before, result };
	}

	test("should update the core and build without touching the binding", async () => {
		const { root, before, result } = await initWithBinding();
		assert.equal(result.status, 0, result.stderr);
		assert.ok(existsSync(join(root, ".agent-factory", "core", "roles.yaml")));
		assert.equal(readText(root, "harness/project.yaml"), before);
		assert.notEqual(
			readText(root, "CLAUDE.md"),
			"existing claude instructions\n",
		);
	});

	test("should create no .agent-factory/previous", async () => {
		const { root } = await initWithBinding();
		assert.ok(!existsSync(join(root, ".agent-factory", "previous")));
	});

	test("should keep the project fixture skills", async () => {
		const { root } = await initWithBinding();
		assert.ok(
			existsSync(join(root, ".agents", "skills", "api-handlers", "SKILL.md")),
		);
	});
});
