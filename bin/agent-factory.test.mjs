import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { stripVTControlCharacters } from 'node:util';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import {
	CLI_FILE,
	captureStream,
	createPackageCopy,
	createProject,
	createProjectWithoutCore,
	createTempDir,
	disposeFixtureProjects,
	filesUnder,
	gitInit,
	PACKAGE_DIR,
	runCli,
} from '../scripts/fixture-project.mjs';
import { main } from './agent-factory.ts';
import { CORE_ENTRIES } from './core-copy.ts';
import { build, check } from './generate.ts';
import { init } from './init.ts';
import { latestTag } from './release.ts';
import { createReporter } from './reporter.ts';
import { summarizeChanges } from './summary.ts';
import { update } from './update.ts';

after(disposeFixtureProjects);

const REFERENCE_TEXT = '# Reference copied from the package\n\nUnique marker 7f3a.\n';

function readText(root, relativePath) {
	return readFileSync(join(root, relativePath), 'utf8');
}

describe('update --from', () => {
	test('should write the core with the package docs/reference.md as .agent-factory/core/README.md', async () => {
		const from = createPackageCopy(REFERENCE_TEXT);
		const root = createTempDir('af-update');
		gitInit(root);
		await update({ projectRoot: root, from });
		assert.ok(existsSync(join(root, '.agent-factory', 'core', 'roles.yaml')));
		assert.equal(readText(root, '.agent-factory/core/README.md'), REFERENCE_TEXT);
		assert.ok(existsSync(join(root, '.agent-factory', 'bin', 'hooks', 'danger-guard.mjs')));
		assert.ok(!existsSync(join(root, '.agent-factory', 'core', 'hooks')));
	});

	test('should write no core README when the source has no docs/reference.md', async () => {
		const from = createPackageCopy();
		rmSync(join(from, 'docs', 'reference.md'));
		const root = createTempDir('af-update-noreference');
		gitInit(root);
		await update({ projectRoot: root, from });
		assert.ok(existsSync(join(root, '.agent-factory', 'core', 'roles.yaml')));
		assert.ok(!existsSync(join(root, '.agent-factory', 'core', 'README.md')));
	});

	test('should write the bundled entry points into .agent-factory/bin', async () => {
		const root = createTempDir('af-update-bin');
		gitInit(root);
		await update({ projectRoot: root, from: PACKAGE_DIR });
		for (const entry of ['ctx.mjs', 'run-metrics.mjs', 'build.mjs', 'check.mjs']) {
			assert.ok(existsSync(join(root, '.agent-factory', 'bin', entry)), `${entry} missing`);
		}
	});

	test('should copy the prebuilt dist of the package into .agent-factory/bin when update runs with no from', async () => {
		const pkg = createPackageCopy();
		symlinkSync(join(PACKAGE_DIR, 'node_modules'), join(pkg, 'node_modules'));
		const dist = join(pkg, 'dist', 'bin');
		rmSync(dist, { recursive: true, force: true });
		mkdirSync(dist, { recursive: true });
		const prebuilt = {
			'build.mjs': 'export const prebuiltMarker = "build-5d1c";\n',
			'check.mjs': 'export const prebuiltMarker = "check-5d1c";\n',
			'model-prices.json': '{"prebuilt":"5d1c"}\n',
		};
		for (const [name, content] of Object.entries(prebuilt)) writeFileSync(join(dist, name), content);
		const root = createProjectWithoutCore();
		const packaged = await import(join(pkg, 'bin', 'update.ts'));
		await packaged.update({ projectRoot: root });
		const binDir = join(root, '.agent-factory', 'bin');
		assert.deepEqual(readdirSync(binDir).sort(), Object.keys(prebuilt).sort());
		for (const [name, content] of Object.entries(prebuilt)) {
			assert.equal(readFileSync(join(binDir, name), 'utf8'), content);
		}
	});

	test('should bundle scripts/build.mjs instead of copying dist when an explicit from has a dist', async () => {
		const from = createPackageCopy();
		const dist = join(from, 'dist', 'bin');
		rmSync(dist, { recursive: true, force: true });
		mkdirSync(dist, { recursive: true });
		writeFileSync(join(dist, 'build.mjs'), 'export const stale = 1\n');
		const root = createTempDir('af-update-from-dist');
		gitInit(root);
		await update({ projectRoot: root, from });
		const built = readText(root, '.agent-factory/bin/build.mjs');
		assert.doesNotMatch(built, /export const stale = 1/);
		assert.ok(built.length > 1000);
		assert.ok(existsSync(join(root, '.agent-factory', 'bin', 'check.mjs')));
	});

	test('should bundle the entry points with esbuild when the source has no dist', async () => {
		const from = createPackageCopy();
		rmSync(join(from, 'dist'), { recursive: true, force: true });
		const root = createTempDir('af-update-nodist');
		gitInit(root);
		await update({ projectRoot: root, from });
		for (const entry of ['ctx.mjs', 'run-metrics.mjs', 'build.mjs', 'check.mjs', 'model-prices.json']) {
			assert.ok(existsSync(join(root, '.agent-factory', 'bin', entry)), `${entry} missing`);
		}
		assert.doesNotMatch(readText(root, '.agent-factory/bin/build.mjs'), /prebuiltMarker/);
	});

	test('should write core.sha256 and set the version to local', async () => {
		const root = createTempDir('af-update-meta');
		gitInit(root);
		await update({ projectRoot: root, from: PACKAGE_DIR });
		assert.ok(readText(root, '.agent-factory/core.sha256').trim().length > 0);
		assert.equal(readText(root, '.agent-factory/version').trim(), 'local');
	});

	test('should run through the command line from a subdirectory of the project', () => {
		const root = createProjectWithoutCore();
		const nested = join(root, 'apps', 'web');
		mkdirSync(nested, { recursive: true });
		const result = runCli(['update', '--from', PACKAGE_DIR], nested);
		assert.equal(result.status, 0, result.stderr);
		assert.ok(existsSync(join(root, '.agent-factory', 'core', 'roles.yaml')));
		assert.ok(!existsSync(join(nested, '.agent-factory')));
	});

	test('should write the core and the version when the command line runs through a symlinked bin', () => {
		const root = createProjectWithoutCore();
		const binDir = join(root, 'node_modules', '.bin');
		mkdirSync(binDir, { recursive: true });
		const link = join(binDir, 'agent-factory');
		symlinkSync(CLI_FILE, link);
		const result = spawnSync(process.execPath, [link, 'update', '--from', PACKAGE_DIR], { cwd: root, encoding: 'utf8' });
		assert.equal(result.status, 0, result.stderr);
		assert.ok(existsSync(join(root, '.agent-factory', 'core', 'roles.yaml')));
		assert.equal(readText(root, '.agent-factory/version').trim(), 'local');
	});
});

describe('update --from with templates', () => {
	async function updateFromPackageWithTemplates() {
		const from = createPackageCopy();
		const template = join(from, 'templates', 'ts-demo');
		mkdirSync(join(template, 'docs'), { recursive: true });
		writeFileSync(join(template, 'docs', 'conventions.md'), '# Demo conventions\n');
		writeFileSync(join(template, 'biome.json'), '{}\n');
		writeFileSync(join(template, 'templates.test.mjs'), 'export {};\n');
		const root = createTempDir('af-update-templates');
		gitInit(root);
		await update({ projectRoot: root, from });
		return root;
	}

	test('should copy the templates into .agent-factory/core/templates when the source package has them', async () => {
		const root = await updateFromPackageWithTemplates();
		assert.equal(readText(root, '.agent-factory/core/templates/ts-demo/docs/conventions.md'), '# Demo conventions\n');
		assert.equal(readText(root, '.agent-factory/core/templates/ts-demo/biome.json'), '{}\n');
	});

	test('should leave the test files under templates out of .agent-factory/core', async () => {
		const root = await updateFromPackageWithTemplates();
		assert.ok(existsSync(join(root, '.agent-factory', 'core', 'templates', 'ts-demo')));
		const copied = filesUnder(join(root, '.agent-factory', 'core')).filter((file) => file.endsWith('.test.mjs'));
		assert.deepEqual(copied, []);
	});

	test('should list the copied templates in core.sha256', async () => {
		const root = await updateFromPackageWithTemplates();
		const manifest = readText(root, '.agent-factory/core.sha256');
		assert.match(manifest, /^[0-9a-f]{64} {2}core\/templates\/ts-demo\/docs\/conventions\.md$/m);
		assert.doesNotMatch(manifest, /\.test\.mjs/);
	});
});

describe('build', () => {
	test('should keep .agent-factory/core, .agent-factory/bin and core.sha256', async () => {
		const root = await createProject();
		const before = filesUnder(join(root, '.agent-factory', 'core')).length;
		build({ projectRoot: root });
		assert.equal(filesUnder(join(root, '.agent-factory', 'core')).length, before);
		assert.ok(existsSync(join(root, '.agent-factory', 'bin')));
		assert.ok(existsSync(join(root, '.agent-factory', 'core.sha256')));
		assert.ok(existsSync(join(root, '.agent-factory', 'version')));
	});

	test('should find the project root from a subdirectory with git rev-parse --show-toplevel', async () => {
		const root = await createProject();
		const nested = join(root, 'apps', 'api');
		await main(['build'], nested);
		assert.ok(existsSync(join(root, 'CLAUDE.md')));
		assert.ok(!existsSync(join(nested, 'CLAUDE.md')));
	});
});

describe('build with a binding that sets tests.verification.harness without harness.docs', () => {
	test('should print the fix on its own line right after the plain error line when the build fails', async () => {
		const root = await createProject();
		const file = join(root, 'harness', 'project.yaml');
		const binding = parseYaml(readFileSync(file, 'utf8'));
		delete binding.harness;
		binding.tests.verification.harness = 'zz-build && zz-check';
		writeFileSync(file, stringifyYaml(binding));

		const result = runCli(['build'], root);

		assert.notEqual(result.status, 0, result.stdout);
		const lines = result.stderr.split('\n');
		const errorIndex = lines.findIndex((line) => line.startsWith('agent-factory: ') && line.includes('harness.docs'));
		assert.notEqual(errorIndex, -1, result.stderr);
		const fix = lines[errorIndex + 1];
		assert.ok(fix !== undefined && fix.trim() !== '' && !fix.startsWith('agent-factory:'), result.stderr);
	});
});

describe('check', () => {
	test('should pass when .agent-factory/core matches core.sha256', async () => {
		const root = await createProject();
		build({ projectRoot: root });
		await assert.doesNotReject(async () => check({ projectRoot: root }));
	});

	test('should fail when a file under .agent-factory/core differs from core.sha256', async () => {
		const root = await createProject();
		build({ projectRoot: root });
		const file = join(root, '.agent-factory', 'core', 'roles.yaml');
		writeFileSync(file, `${readFileSync(file, 'utf8')}\n# tampered\n`);
		await assert.rejects(async () => check({ projectRoot: root }), /core\.sha256|roles\.yaml/);
	});

	test('should fail when a file was added under .agent-factory/core', async () => {
		const root = await createProject();
		build({ projectRoot: root });
		writeFileSync(join(root, '.agent-factory', 'core', 'extra.md'), 'extra\n');
		await assert.rejects(async () => check({ projectRoot: root }), /core\.sha256|extra\.md/);
	});

	async function checkFailureAfter(tamper) {
		const root = await createProject();
		build({ projectRoot: root });
		tamper(join(root, '.agent-factory', 'bin'));
		let message = '';
		await assert.rejects(
			async () => check({ projectRoot: root }),
			(error) => {
				message = error.message;
				return true;
			},
		);
		return message;
	}

	test('should fail naming the bundle when a hook under .agent-factory/bin differs from core.sha256', async () => {
		const message = await checkFailureAfter((bin) => {
			const file = join(bin, 'hooks', 'block-source-writes.mjs');
			writeFileSync(file, `${readFileSync(file, 'utf8')}\n// tampered\n`);
		});
		assert.match(message, /\.agent-factory\/bin\/hooks\/block-source-writes\.mjs differs from \.agent-factory\/core\.sha256/);
	});

	test('should fail naming the bundle when a hook under .agent-factory/bin was removed', async () => {
		const message = await checkFailureAfter((bin) => rmSync(join(bin, 'hooks', 'danger-guard.mjs')));
		assert.match(message, /\.agent-factory\/bin\/hooks\/danger-guard\.mjs is missing but \.agent-factory\/core\.sha256 lists it/);
	});

	test('should fail naming the file when a file was added under .agent-factory/bin', async () => {
		const message = await checkFailureAfter((bin) => writeFileSync(join(bin, 'hooks', 'extra.mjs'), 'export {};\n'));
		assert.match(message, /\.agent-factory\/bin\/hooks\/extra\.mjs is not listed in \.agent-factory\/core\.sha256/);
	});

	test('should report the listed bundles as missing when .agent-factory/bin does not exist', async () => {
		const message = await checkFailureAfter((bin) => rmSync(bin, { recursive: true }));
		assert.match(message, /\.agent-factory\/bin\/check\.mjs is missing but \.agent-factory\/core\.sha256 lists it/);
	});
});

describe('init without a binding', () => {
	async function initProject(seed) {
		const root = createTempDir('af-init');
		gitInit(root);
		seed?.(root);
		const result = runCli(['init', '--from', PACKAGE_DIR], root);
		assert.equal(result.status, 0, result.stderr);
		return { root, result };
	}

	function seedPrevious(root) {
		writeFileSync(join(root, 'CLAUDE.md'), 'previous claude instructions\n');
		writeFileSync(join(root, 'AGENTS.md'), 'previous agents instructions\n');
		mkdirSync(join(root, '.claude'), { recursive: true });
		writeFileSync(join(root, '.claude', 'settings.json'), '{"previous":true}\n');
		mkdirSync(join(root, '.codex'), { recursive: true });
		writeFileSync(join(root, '.codex', 'config.toml'), 'previous = true\n');
	}

	test('should write a neutral template naming none of the fixture project', async () => {
		const { root } = await initProject();
		const written = ['harness/project.yaml', 'harness/instructions.md'].map((file) => readText(root, file)).join('\n');
		for (const term of ['Stockroom', 'EVAL-', 'fixture', 'harness-evals']) assert.ok(!written.includes(term), `the template names ${term}`);
		const binding = parseYaml(readText(root, 'harness/project.yaml'));
		assert.equal(binding.environments.length, 1);
	});

	test('should pass the check after writing the template and building', async () => {
		const { root } = await initProject();
		const result = runCli(['check'], root);
		assert.equal(result.status, 0, result.stderr);
	});

	test('should copy none of the fixture skills', async () => {
		const { root } = await initProject();
		for (const skill of ['api-handlers', 'shared-schemas', 'test-impact', 'web-views']) {
			assert.ok(!existsSync(join(root, '.agents', 'skills', skill)), skill);
		}
	});

	test('should run the build without creating apps', async () => {
		const { root } = await initProject();
		assert.ok(existsSync(join(root, 'CLAUDE.md')));
		assert.ok(existsSync(join(root, '.claude', 'settings.json')));
		assert.ok(!existsSync(join(root, 'apps')));
	});

	test('should print the line telling to open Claude and run /setup', async () => {
		const { result } = await initProject();
		assert.ok(result.stdout.split('\n').includes('agent-factory init -> open Claude and run /setup'), result.stdout);
	});

	test('should copy the pre-existing instructions and provider folders into .agent-factory/previous with their paths', async () => {
		const { root } = await initProject(seedPrevious);
		assert.equal(readText(root, '.agent-factory/previous/CLAUDE.md'), 'previous claude instructions\n');
		assert.equal(readText(root, '.agent-factory/previous/AGENTS.md'), 'previous agents instructions\n');
		assert.equal(readText(root, '.agent-factory/previous/.claude/settings.json'), '{"previous":true}\n');
		assert.equal(readText(root, '.agent-factory/previous/.codex/config.toml'), 'previous = true\n');
	});

	test('should copy a pre-existing apps/*/AGENTS.md into .agent-factory/previous with its path', async () => {
		const { root } = await initProject((seeded) => {
			mkdirSync(join(seeded, 'apps', 'web'), { recursive: true });
			writeFileSync(join(seeded, 'apps', 'web', 'AGENTS.md'), 'previous web rules\n');
		});
		assert.equal(readText(root, '.agent-factory/previous/apps/web/AGENTS.md'), 'previous web rules\n');
	});
});

const REPOSITORY_URL = 'git+https://github.com/alex129/agent-factory.git';

function git(cwd, args) {
	const result = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], {
		cwd,
		encoding: 'utf8',
	});
	assert.equal(result.status, 0, result.stderr);
}

function createTaggedRepository(tags) {
	const root = createTempDir('af-tags');
	gitInit(root);
	writeFileSync(join(root, 'file.txt'), 'content\n');
	git(root, ['add', '.']);
	git(root, ['commit', '--quiet', '-m', 'initial']);
	for (const tag of tags) git(root, ['tag', tag]);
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

describe('latestTag', () => {
	test('should return the highest vX.Y.Z tag when the repository has release, prerelease and other tags', () => {
		const url = createTaggedRepository(['v1.9.0', 'v2.0.9', 'v2.0.10', 'v2.1.0-beta.1', 'other']);
		assert.equal(latestTag(url, spawnSync), 'v2.0.10');
	});

	test('should throw cannot read release tags when the repository has no v tag', () => {
		const url = createTaggedRepository(['other']);
		assert.throws(() => latestTag(url, spawnSync), new RegExp(`cannot read release tags from ${url}`));
	});

	test('should query the url without the git+ prefix and disable the credential prompt when it lists the tags', () => {
		const { calls, run } = recordingRun({
			status: 0,
			stdout: 'sha\trefs/tags/v1.0.0\n',
		});
		assert.equal(latestTag('git+https://example/x.git', run), 'v1.0.0');
		assert.equal(calls.length, 1);
		assert.equal(calls[0].command, 'git');
		assert.ok(calls[0].args.includes('https://example/x.git'));
		assert.ok(!calls[0].args.some((arg) => arg.startsWith('git+')));
		assert.equal(calls[0].options.env.GIT_TERMINAL_PROMPT, '0');
	});

	test('should name the url without the git+ prefix when the listing fails', () => {
		const { run } = recordingRun({ status: 128, stdout: '' });
		assert.throws(
			() => latestTag('git+https://example/x.git', run),
			(error) => error.message === 'cannot read release tags from https://example/x.git',
		);
	});

	test('should throw cannot read release tags when the repository does not exist', () => {
		const url = `file://${join(createTempDir('af-missing'), 'absent')}`;
		assert.throws(() => latestTag(url, spawnSync), new RegExp(`cannot read release tags from ${url}`));
	});
});

describe('main install of a release tag', () => {
	test('should relaunch npx with the repository url, the tag and AGENT_FACTORY_TAG when update gets a tag', async () => {
		const root = createProjectWithoutCore();
		const { calls, run } = recordingRun();
		await main(['update', 'v9.9.9'], root, { env: {}, run });
		assert.equal(calls.length, 1);
		assert.equal(calls[0].command, 'npx');
		assert.deepEqual(calls[0].args, ['--yes', `${REPOSITORY_URL}#v9.9.9`, 'update', 'v9.9.9']);
		assert.equal(calls[0].options.env.AGENT_FACTORY_TAG, 'v9.9.9');
		assert.ok(!existsSync(join(root, '.agent-factory')));
	});

	test('should relaunch npx with the latest tag when update gets no tag', async () => {
		const root = createProjectWithoutCore();
		const calls = [];
		const run = (command, args, options) => {
			calls.push({ command, args, options });
			if (command === 'git')
				return {
					status: 0,
					stdout: 'sha1\trefs/tags/v2.0.1\nsha2\trefs/tags/v2.0.0\n',
				};
			return { status: 0 };
		};
		await main(['update'], root, { env: {}, run });
		const relaunches = calls.filter((call) => call.command === 'npx');
		assert.equal(relaunches.length, 1);
		assert.deepEqual(relaunches[0].args, ['--yes', `${REPOSITORY_URL}#v2.0.1`, 'update', 'v2.0.1']);
		assert.equal(relaunches[0].options.env.AGENT_FACTORY_TAG, 'v2.0.1');
		assert.ok(calls[0].args.includes('https://github.com/alex129/agent-factory.git'));
	});

	test('should relaunch npx with init when init gets a tag', async () => {
		const root = createProjectWithoutCore();
		const { calls, run } = recordingRun();
		await main(['init', 'v9.9.9'], root, { env: {}, run });
		assert.equal(calls.length, 1);
		assert.equal(calls[0].command, 'npx');
		assert.deepEqual(calls[0].args, ['--yes', `${REPOSITORY_URL}#v9.9.9`, 'init', 'v9.9.9']);
		assert.equal(calls[0].options.env.AGENT_FACTORY_TAG, 'v9.9.9');
		assert.ok(!existsSync(join(root, '.agent-factory')));
	});

	test('should not relaunch and write the tag as version when AGENT_FACTORY_TAG equals the tag', async () => {
		const root = createProjectWithoutCore();
		const { calls, run } = recordingRun();
		await main(['update', 'v9.9.9'], root, {
			env: { AGENT_FACTORY_TAG: 'v9.9.9' },
			run,
		});
		assert.equal(calls.length, 0);
		assert.equal(readText(root, '.agent-factory/version').trim(), 'v9.9.9');
	});

	test('should set exit code 1 when the relaunch fails to spawn', async () => {
		const root = createProjectWithoutCore();
		const { run } = recordingRun({
			status: null,
			error: new Error('spawn npx ENOENT'),
		});
		const previous = process.exitCode;
		try {
			await main(['update', 'v9.9.9'], root, { env: {}, run });
			assert.equal(process.exitCode, 1);
		} finally {
			process.exitCode = previous;
		}
	});
});

describe('update command line', () => {
	test('should build and check the project when update --from runs in a project with a binding', () => {
		const root = createProjectWithoutCore();
		const result = runCli(['update', '--from', PACKAGE_DIR], root);
		assert.equal(result.status, 0, result.stderr);
		assert.ok(existsSync(join(root, '.agent-factory', 'core', 'roles.yaml')));
		assert.ok(existsSync(join(root, 'CLAUDE.md')));
		assert.ok(existsSync(join(root, '.claude', 'settings.json')));
	});

	test('should exit 1 and report the check problems when the installed core fails the check after update --from', () => {
		const from = createPackageCopy();
		const orchestrator = join(from, 'roles', 'orchestrator.md');
		writeFileSync(orchestrator, `${readFileSync(orchestrator, 'utf8')}\nStockroom is named here.\n`);
		const root = createProjectWithoutCore();
		const result = runCli(['update', '--from', from], root);
		assert.equal(result.status, 1, result.stdout);
		assert.match(result.stderr, /Stockroom|project term/);
	});
});

describe('init with a binding', () => {
	async function initWithBinding() {
		const root = createProjectWithoutCore();
		const before = readText(root, 'harness/project.yaml');
		writeFileSync(join(root, 'CLAUDE.md'), 'existing claude instructions\n');
		const result = runCli(['init', '--from', PACKAGE_DIR], root);
		assert.equal(result.status, 0, result.stderr);
		return { root, before, result };
	}

	test('should set the harness aside unchanged, write the template and build when the binding is valid', async () => {
		const { root, before, result } = await initWithBinding();
		assert.equal(result.status, 0, result.stderr);
		assert.ok(existsSync(join(root, '.agent-factory', 'core', 'roles.yaml')));
		assert.equal(readText(root, '.agent-factory/previous/harness/project.yaml'), before);
		assert.notEqual(readText(root, 'harness/project.yaml'), before);
		assert.ok(!readText(root, 'harness/project.yaml').includes('Stockroom'));
		assert.notEqual(readText(root, 'CLAUDE.md'), 'existing claude instructions\n');
		assert.ok(result.stdout.split('\n').includes('agent-factory init -> open Claude and run /setup'), result.stdout);
	});

	test('should keep the project fixture skills', async () => {
		const { root } = await initWithBinding();
		assert.ok(existsSync(join(root, '.agents', 'skills', 'api-handlers', 'SKILL.md')));
	});

	test('should set the harness aside and finish instead of stopping when the binding lacks a key a token reads', () => {
		const root = createProjectWithoutCore();
		const file = join(root, 'harness', 'project.yaml');
		const binding = parseYaml(readFileSync(file, 'utf8'));
		delete binding.ci.names.tests;
		writeFileSync(file, stringifyYaml(binding));
		const before = readFileSync(file, 'utf8');
		const result = runCli(['init', '--from', PACKAGE_DIR], root);
		assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
		assert.equal(readText(root, '.agent-factory/previous/harness/project.yaml'), before);
		assert.equal(runCli(['check'], root).status, 0);
	});

	test('should keep a binding valid in shape and report the key when the build fails on a missing key a token reads', () => {
		const root = createProjectWithoutCore();
		const file = join(root, 'harness', 'project.yaml');
		const installed = runCli(['init', '--from', PACKAGE_DIR], root);
		assert.equal(installed.status, 0, installed.stderr);
		const binding = parseYaml(readFileSync(file, 'utf8'));
		delete binding.ci.names.tests;
		writeFileSync(file, stringifyYaml(binding));
		const before = readFileSync(file, 'utf8');
		const result = runCli(['build'], root);
		assert.notEqual(result.status, 0, result.stdout);
		const output = `${result.stdout}${result.stderr}`;
		assert.match(output, /ci\.names\.tests/);
		assert.match(output, /add `ci\.names\.tests` to harness\/project\.yaml/);
		assert.equal(readFileSync(file, 'utf8'), before);
	});
});

describe('init with a binding that fails validation', () => {
	const OLD_COPY_MARKER = 'old-copy-marker.txt';

	function createInvalidProject() {
		const root = createProjectWithoutCore();
		const file = join(root, 'harness', 'project.yaml');
		const binding = parseYaml(readFileSync(file, 'utf8'));
		delete binding.toolchain;
		writeFileSync(file, stringifyYaml(binding));
		return { root, broken: readFileSync(file, 'utf8') };
	}

	function initInvalidProject() {
		const { root, broken } = createInvalidProject();
		writeFileSync(join(root, 'CLAUDE.md'), 'previous claude instructions\n');
		mkdirSync(join(root, '.claude'), { recursive: true });
		writeFileSync(join(root, '.claude', 'settings.json'), '{"previous":true}\n');
		mkdirSync(join(root, '.agent-factory', 'previous', 'harness'), {
			recursive: true,
		});
		writeFileSync(join(root, '.agent-factory', 'previous', 'harness', OLD_COPY_MARKER), 'older copy\n');
		const result = runCli(['init', '--from', PACKAGE_DIR], root);
		return { root, broken, result };
	}

	test('should print no validation error for the binding it sets aside', () => {
		const { result } = initInvalidProject();
		assert.equal(result.status, 0, result.stderr);
		assert.ok(!`${result.stdout}${result.stderr}`.includes('harness/project.yaml: toolchain is missing'), `${result.stdout}${result.stderr}`);
	});

	test('should move harness to .agent-factory/previous/harness replacing an older copy', () => {
		const { root, broken } = initInvalidProject();
		assert.equal(readText(root, '.agent-factory/previous/harness/project.yaml'), broken);
		assert.ok(existsSync(join(root, '.agent-factory', 'previous', 'harness', 'instructions.md')));
		assert.ok(!existsSync(join(root, '.agent-factory', 'previous', 'harness', OLD_COPY_MARKER)));
	});

	test('should copy the previous agent files into .agent-factory/previous', () => {
		const { root } = initInvalidProject();
		assert.equal(readText(root, '.agent-factory/previous/CLAUDE.md'), 'previous claude instructions\n');
		assert.equal(readText(root, '.agent-factory/previous/.claude/settings.json'), '{"previous":true}\n');
	});

	test('should print a set-aside line for the harness and each previous agent file', () => {
		const { result } = initInvalidProject();
		const lines = result.stdout.split('\n');
		for (const line of [
			'harness -> .agent-factory/previous/harness',
			'CLAUDE.md -> .agent-factory/previous/CLAUDE.md',
			'.claude -> .agent-factory/previous/.claude',
		]) {
			assert.ok(lines.includes(line), `${line}\n${result.stdout}`);
		}
	});

	test('should write the neutral template, build and print the setup hint', () => {
		const { root, broken, result } = initInvalidProject();
		const written = readText(root, 'harness/project.yaml');
		assert.notEqual(written, broken);
		assert.ok(!written.includes('Stockroom'));
		assert.ok(existsSync(join(root, 'harness', 'instructions.md')));
		assert.notEqual(readText(root, 'CLAUDE.md'), 'previous claude instructions\n');
		assert.ok(result.stdout.split('\n').includes('agent-factory init -> open Claude and run /setup'), result.stdout);
	});
});

describe('init with project skills named like core skills', () => {
	function initWithSkills() {
		const root = createProjectWithoutCore();
		for (const name of ['task', 'my-skill']) {
			mkdirSync(join(root, '.agents', 'skills', name), { recursive: true });
			writeFileSync(
				join(root, '.agents', 'skills', name, 'SKILL.md'),
				`---\nname: ${name}\ndescription: Use when testing ${name}\n---\n\n# ${name}\n`,
			);
		}
		const result = runCli(['init', '--from', PACKAGE_DIR], root);
		return { root, result };
	}

	test('should move a core skill name to .agent-factory/previous/.agents/skills and print it', () => {
		const { root, result } = initWithSkills();
		assert.equal(result.status, 0, result.stderr);
		assert.ok(existsSync(join(root, '.agent-factory', 'previous', '.agents', 'skills', 'task', 'SKILL.md')));
		assert.ok(!existsSync(join(root, '.agents', 'skills', 'task')));
		assert.ok(result.stdout.includes('.agents/skills/task'), result.stdout);
	});

	test('should keep a project skill that no core skill shares its name with', () => {
		const { root, result } = initWithSkills();
		assert.equal(result.status, 0, result.stderr);
		assert.ok(existsSync(join(root, '.agents', 'skills', 'my-skill', 'SKILL.md')));
		assert.ok(!existsSync(join(root, '.agent-factory', 'previous', '.agents', 'skills', 'my-skill')));
	});
});

const COLLIDING_HOOKS = ['danger-guard', 'require-report'];

function projectWithCollisions() {
	const root = createProjectWithoutCore();
	for (const name of [...COLLIDING_HOOKS, 'my-hook']) {
		mkdirSync(join(root, 'harness', 'hooks'), { recursive: true });
		writeFileSync(join(root, 'harness', 'hooks', `${name}.sh`), `#!/usr/bin/env bash\n# ${name}\nexit 0\n`);
	}
	for (const name of ['task', 'my-skill']) {
		mkdirSync(join(root, '.agents', 'skills', name), { recursive: true });
		writeFileSync(join(root, '.agents', 'skills', name, 'SKILL.md'), `---\nname: ${name}\ndescription: Use when testing ${name}\n---\n\n# ${name}\n`);
	}
	return root;
}

function assertCollisionsSetAside(root) {
	const previous = join(root, '.agent-factory', 'previous');
	for (const name of COLLIDING_HOOKS) {
		assert.ok(existsSync(join(previous, 'harness', 'hooks', `${name}.sh`)), `${name} in previous`);
		assert.ok(!existsSync(join(root, 'harness', 'hooks', `${name}.sh`)), `${name} gone from the project`);
	}
	assert.ok(existsSync(join(previous, '.agents', 'skills', 'task', 'SKILL.md')));
	assert.ok(!existsSync(join(root, '.agents', 'skills', 'task')));
	assert.ok(existsSync(join(root, 'harness', 'hooks', 'my-hook.sh')));
	assert.ok(!existsSync(join(previous, 'harness', 'hooks', 'my-hook.sh')));
	assert.ok(existsSync(join(root, '.agents', 'skills', 'my-skill', 'SKILL.md')));
	assert.ok(!existsSync(join(previous, '.agents', 'skills', 'my-skill')));
}

function movedLines(text) {
	return text.split('\n').filter((line) => /(hooks\/|skills\/).* -> \.agent-factory\/previous\//.test(line));
}

describe('update with project files named like core files', () => {
	test('should set aside the colliding hooks and the colliding skill and build when update runs', () => {
		const root = projectWithCollisions();
		const result = runCli(['update', '--from', PACKAGE_DIR], root);
		assert.equal(result.status, 0, result.stderr);
		assertCollisionsSetAside(root);
		assert.doesNotMatch(result.stderr, /collision/);
	});

	test('should print one warn line per move when update runs and names the moved files', () => {
		const root = projectWithCollisions();
		const result = runCli(['update', '--from', PACKAGE_DIR], root);
		const lines = movedLines(result.stdout);
		assert.equal(lines.length, 3, result.stdout);
		assert.ok(lines.includes('harness/hooks/danger-guard.sh -> .agent-factory/previous/harness/hooks/danger-guard.sh'), result.stdout);
		assert.ok(lines.includes('.agents/skills/task -> .agent-factory/previous/.agents/skills/task'), result.stdout);
		assert.doesNotMatch(result.stdout, /files set aside/);
	});

	test('should print one warn line per move when update runs without a terminal', () => {
		const root = projectWithCollisions();
		const result = runCli(['update', '--from', PACKAGE_DIR], root);
		assert.equal(movedLines(result.stdout).length, 3, result.stdout);
	});

	test('should replace an older previous copy and set aside only the hooks when only hooks collide', () => {
		const root = createProjectWithoutCore();
		mkdirSync(join(root, 'harness', 'hooks'), { recursive: true });
		writeFileSync(join(root, 'harness', 'hooks', 'danger-guard.sh'), '#!/usr/bin/env bash\n# new\nexit 0\n');
		mkdirSync(join(root, '.agent-factory', 'previous', 'harness', 'hooks'), { recursive: true });
		writeFileSync(join(root, '.agent-factory', 'previous', 'harness', 'hooks', 'danger-guard.sh'), '# old\n');
		const result = runCli(['update', '--from', PACKAGE_DIR], root);
		assert.equal(result.status, 0, result.stderr);
		assert.equal(movedLines(result.stdout).length, 1, result.stdout);
		assert.match(readFileSync(join(root, '.agent-factory', 'previous', 'harness', 'hooks', 'danger-guard.sh'), 'utf8'), /# new/);
		assert.ok(!existsSync(join(root, 'harness', 'hooks', 'danger-guard.sh')));
	});
});

function projectWithDeclaredCollidingHook() {
	const root = createProjectWithoutCore();
	const file = join(root, 'harness', 'project.yaml');
	const binding = parseYaml(readFileSync(file, 'utf8'));
	binding.hooks = { ...binding.hooks, global: ['require-report'] };
	writeFileSync(file, stringifyYaml(binding));
	mkdirSync(join(root, 'harness', 'hooks'), { recursive: true });
	writeFileSync(join(root, 'harness', 'hooks', 'require-report.sh'), '#!/usr/bin/env bash\n# mine\nexit 0\n');
	return root;
}

describe('update with a declared project hook named like a core hook', () => {
	test('should set the hook aside, drop its declaration and build when update runs', () => {
		const root = projectWithDeclaredCollidingHook();
		const result = runCli(['update', '--from', PACKAGE_DIR], root);
		assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
		assert.match(readText(root, '.agent-factory/previous/harness/hooks/require-report.sh'), /# mine/);
		assert.ok(!existsSync(join(root, 'harness', 'hooks', 'require-report.sh')));
		const binding = parseYaml(readText(root, 'harness/project.yaml'));
		assert.ok(!(binding.hooks?.global ?? []).includes('require-report'));
		assert.equal(runCli(['check'], root).status, 0);
	});
});

describe('update migration of the binding', () => {
	test('should add reports.templates.doubt to the binding when it lacks it and the binding then loads', () => {
		const root = createProjectWithoutCore();
		const file = join(root, 'harness', 'project.yaml');
		const binding = parseYaml(readFileSync(file, 'utf8'));
		delete binding.reports.templates.doubt;
		writeFileSync(file, stringifyYaml(binding));
		const result = runCli(['update', '--from', PACKAGE_DIR], root);
		assert.equal(result.status, 0, result.stderr);
		const migrated = parseYaml(readText(root, 'harness/project.yaml'));
		assert.equal(typeof migrated.reports.templates.doubt, 'string');
		assert.ok(migrated.reports.templates.doubt.length > 0);
	});

	test('should print harness/project.yaml: added reports.templates.doubt when the binding lacks it', () => {
		const root = createProjectWithoutCore();
		const file = join(root, 'harness', 'project.yaml');
		const binding = parseYaml(readFileSync(file, 'utf8'));
		delete binding.reports.templates.doubt;
		writeFileSync(file, stringifyYaml(binding));
		const result = runCli(['update', '--from', PACKAGE_DIR], root);
		assert.equal(result.status, 0, result.stderr);
		assert.ok(result.stdout.split('\n').includes('harness/project.yaml: added reports.templates.doubt'), result.stdout);
	});

	test('should print no harness/project.yaml migration line when nothing is missing', () => {
		const root = createProjectWithoutCore();
		const first = runCli(['update', '--from', PACKAGE_DIR], root);
		assert.equal(first.status, 0, first.stderr);
		const second = runCli(['update', '--from', PACKAGE_DIR], root);
		assert.equal(second.status, 0, second.stderr);
		assert.ok(!second.stdout.includes('harness/project.yaml: '), second.stdout);
	});

	test('should set the binding aside and write the template when init finds a project.yaml that does not parse', () => {
		const root = createProjectWithoutCore();
		const file = join(root, 'harness', 'project.yaml');
		writeFileSync(file, 'product: [unclosed\n');
		const result = runCli(['init', '--from', PACKAGE_DIR], root);
		assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
		assert.equal(readText(root, '.agent-factory/previous/harness/project.yaml'), 'product: [unclosed\n');
		assert.notEqual(readText(root, 'harness/project.yaml'), 'product: [unclosed\n');
		assert.equal(runCli(['check'], root).status, 0);
	});

	test('should leave an unparseable binding untouched and name harness/project.yaml when update runs on it', () => {
		const root = createProjectWithoutCore();
		const file = join(root, 'harness', 'project.yaml');
		writeFileSync(file, 'product: [unclosed\n');
		const result = runCli(['update', '--from', PACKAGE_DIR], root);
		assert.equal(readText(root, 'harness/project.yaml'), 'product: [unclosed\n');
		const output = `${result.stdout}${result.stderr}`;
		assert.ok(output.includes('harness/project.yaml'), output);
		assert.ok(!output.includes('    at '), output);
	});

	test('should keep the binding byte-identical when nothing is missing', () => {
		const root = createProjectWithoutCore();
		const first = runCli(['update', '--from', PACKAGE_DIR], root);
		assert.equal(first.status, 0, first.stderr);
		const before = readText(root, 'harness/project.yaml');
		const second = runCli(['update', '--from', PACKAGE_DIR], root);
		assert.equal(second.status, 0, second.stderr);
		assert.equal(readText(root, 'harness/project.yaml'), before);
	});

	test('should copy defaults.yaml to .agent-factory/core/defaults.yaml', async () => {
		const root = createTempDir('af-update-defaults');
		gitInit(root);
		await update({ projectRoot: root, from: PACKAGE_DIR });
		assert.equal(readText(root, '.agent-factory/core/defaults.yaml'), readFileSync(join(PACKAGE_DIR, 'defaults.yaml'), 'utf8'));
	});

	test('should write a binding that loads with reports present when init runs on an empty project', () => {
		const root = createTempDir('af-init-reports');
		gitInit(root);
		const result = runCli(['init', '--from', PACKAGE_DIR], root);
		assert.equal(result.status, 0, result.stderr);
		const binding = parseYaml(readText(root, 'harness/project.yaml'));
		assert.equal(typeof binding.reports.templates.doubt, 'string');
		assert.equal(runCli(['check'], root).status, 0);
	});
});

describe('package.json runtime footprint', () => {
	const manifest = JSON.parse(readFileSync(join(PACKAGE_DIR, 'package.json'), 'utf8'));

	test('should keep esbuild out of dependencies and in devDependencies', () => {
		assert.equal(manifest.dependencies.esbuild, undefined);
		assert.ok(manifest.devDependencies.esbuild);
	});

	test('should list only yaml and @clack/prompts as dependencies', () => {
		assert.deepEqual(Object.keys(manifest.dependencies).sort(), ['@clack/prompts', 'yaml']);
	});

	test('should declare no install-time script', () => {
		for (const name of ['prepare', 'postinstall', 'install', 'preinstall']) {
			assert.equal(manifest.scripts?.[name], undefined, `${name} must not exist`);
		}
	});

	test('should ship dist in the files list', () => {
		assert.ok(manifest.files.some((entry) => entry.replace(/\/$/, '') === 'dist'));
	});

	test('should keep accepting any Node 22 when a consumer installs the package', () => {
		assert.equal(manifest.engines.node, '>=22');
	});
});

describe('npm package contents', () => {
	test('should list every core entry when the package is packed', () => {
		const output = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
			cwd: PACKAGE_DIR,
			encoding: 'utf8',
			env: { ...process.env, npm_config_offline: 'true' },
		});
		const packed = JSON.parse(output)[0].files.map((file) => file.path);
		assert.ok(packed.includes('defaults.yaml'));
		for (const entry of CORE_ENTRIES) {
			const listed = packed.some((path) => path === entry || path.startsWith(`${entry}/`));
			assert.ok(listed, `${entry} is missing from the package`);
			const tracked = execFileSync('git', ['ls-files', entry], {
				cwd: PACKAGE_DIR,
				encoding: 'utf8',
			})
				.split('\n')
				.filter((path) => path && !path.endsWith('.test.mjs'));
			for (const path of tracked) {
				assert.ok(packed.includes(path), `${path} is missing from the package`);
			}
		}
	});
});

describe('init detecting the project', () => {
	function createPnpmProject() {
		const root = createTempDir('af-init-detect');
		gitInit(root);
		writeFileSync(join(root, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n");
		writeFileSync(join(root, 'pnpm-workspace.yaml'), "packages:\n  - 'apps/*'\n");
		writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'acme', private: true, devDependencies: { vitest: '^2.0.0' } }));
		for (const app of ['web', 'api']) {
			mkdirSync(join(root, 'apps', app), { recursive: true });
			const scripts = { test: 'vitest run', lint: 'biome lint .', typecheck: 'tsc --noEmit' };
			writeFileSync(join(root, 'apps', app, 'package.json'), JSON.stringify({ name: app, scripts }));
		}
		return root;
	}

	function interactiveReporterStub() {
		return {
			interactive: true,
			intro() {},
			async step(_label, run) {
				return run();
			},
			log() {},
			warn() {},
			error() {},
			summary() {},
			outro() {},
		};
	}

	function scriptedPrompter(script) {
		const asked = [];
		const answer = async (options) => {
			asked.push(options.message);
			const match = script.find(([pattern]) => pattern.test(options.message));
			return match === undefined ? options.initialValue : match[1];
		};
		return { asked, text: answer, select: answer, confirm: answer };
	}

	function createRootPackageProject() {
		const root = createTempDir('af-init-root');
		gitInit(root);
		writeFileSync(join(root, 'package-lock.json'), '{}\n');
		writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'solo', scripts: { test: 'jest' }, devDependencies: { jest: '^29.0.0' } }));
		return root;
	}

	test('should write the package manager and one root environment when init runs without a terminal on a workspace project', () => {
		const root = createPnpmProject();
		const result = runCli(['init', '--from', PACKAGE_DIR], root);
		assert.equal(result.status, 0, result.stderr);
		const binding = parseYaml(readText(root, 'harness/project.yaml'));
		assert.equal(binding.toolchain.package_manager, 'pnpm');
		assert.equal(binding.environments.length, 1);
		assert.deepEqual(binding.environments[0].paths, ['./']);
	});

	test('should write one root environment and pass build and check when init runs on a project with a root package.json', () => {
		const root = createRootPackageProject();
		const result = runCli(['init', '--from', PACKAGE_DIR], root);
		assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
		const binding = parseYaml(readText(root, 'harness/project.yaml'));
		assert.equal(binding.environments.length, 1);
		assert.deepEqual(binding.environments[0].paths, ['./']);
		assert.deepEqual(binding.code_roots, ['./']);
		assert.equal(runCli(['build'], root).status, 0);
		const checked = runCli(['check'], root);
		assert.equal(checked.status, 0, `${checked.stdout}${checked.stderr}`);
		assert.notEqual(binding.toolchain.unit_test_runner, 'jest');
	});

	test('should keep the environments of a valid binding with several environments when update runs', () => {
		const root = createRootPackageProject();
		assert.equal(runCli(['init', '--from', PACKAGE_DIR], root).status, 0);
		const file = join(root, 'harness', 'project.yaml');
		const binding = parseYaml(readFileSync(file, 'utf8'));
		binding.environments = [
			{ ...binding.environments[0], paths: ['apps/web/'] },
			{ ...binding.environments[0], id: 'api', label: 'Api', paths: ['apps/api/'] },
		];
		binding.code_roots = ['apps/web/', 'apps/api/'];
		writeFileSync(file, stringifyYaml(binding));
		const before = readText(root, 'harness/project.yaml');
		const result = runCli(['update', '--from', PACKAGE_DIR], root);
		assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
		assert.equal(readText(root, 'harness/project.yaml'), before);
		const kept = parseYaml(readText(root, 'harness/project.yaml'));
		assert.deepEqual(
			kept.environments.map((environment) => environment.id),
			['app', 'api'],
		);
	});

	test('should pass the check and keep the plain setup line when init runs without a terminal on a detected project', () => {
		const root = createPnpmProject();
		const result = runCli(['init', '--from', PACKAGE_DIR], root);
		assert.equal(result.status, 0, result.stderr);
		assert.match(result.stdout, /agent-factory init -> open Claude and run \/setup/);
		const checked = runCli(['check'], root);
		assert.equal(checked.status, 0, `${checked.stdout}${checked.stderr}`);
	});

	test('should ask the questions and set the previous harness aside unchanged when init runs again on a valid binding', async () => {
		const root = createPnpmProject();
		const first = runCli(['init', '--from', PACKAGE_DIR], root);
		assert.equal(first.status, 0, first.stderr);
		const before = readText(root, 'harness/project.yaml');
		const prompter = scriptedPrompter([]);
		const summaries = [];
		const outros = [];
		const reporter = {
			...interactiveReporterStub(),
			summary: (title, lines) => summaries.push([title, lines]),
			outro: (message) => outros.push(message),
		};
		await init({ projectRoot: root, from: PACKAGE_DIR, reporter, prompter });
		assert.ok(prompter.asked.length > 0);
		assert.equal(readText(root, '.agent-factory/previous/harness/project.yaml'), before);
		assert.ok(summaries.some(([title]) => title.includes('set aside')));
		assert.ok(existsSync(join(root, 'harness', 'project.yaml')));
		assert.match(outros.at(-1), /\/setup/);
	});

	test('should ask nothing and write the detected values when init runs with a prompter in a non-interactive reporter', async () => {
		const root = createPnpmProject();
		const prompter = scriptedPrompter([]);
		await init({ projectRoot: root, from: PACKAGE_DIR, reporter: { ...interactiveReporterStub(), interactive: false }, prompter });
		assert.deepEqual(prompter.asked, []);
		const binding = parseYaml(readText(root, 'harness/project.yaml'));
		assert.equal(binding.toolchain.package_manager, 'pnpm');
		assert.equal(binding.environments.length, 1);
		assert.deepEqual(binding.environments[0].paths, ['./']);
	});

	test('should ask no environment question when init runs with a prompter in an interactive reporter', async () => {
		const root = createPnpmProject();
		const prompter = scriptedPrompter([]);
		await init({ projectRoot: root, from: PACKAGE_DIR, reporter: interactiveReporterStub(), prompter });
		assert.ok(prompter.asked.length > 0);
		assert.doesNotMatch(prompter.asked.join('\n'), /environment/i);
	});

	test('should ask the questions again when a previous init was cancelled at a prompt', async () => {
		const root = createPnpmProject();
		const cancelling = {
			async text() {
				throw new Error('init cancelled');
			},
		};
		await assert.rejects(init({ projectRoot: root, from: PACKAGE_DIR, reporter: interactiveReporterStub(), prompter: cancelling }), /init cancelled/);
		const prompter = scriptedPrompter([]);
		await init({ projectRoot: root, from: PACKAGE_DIR, reporter: interactiveReporterStub(), prompter });
		assert.ok(prompter.asked.length > 0);
	});

	test('should keep a pre-existing harness file, leave no binding and ask again when writing the answers fails', async () => {
		const root = createPnpmProject();
		mkdirSync(join(root, 'harness'), { recursive: true });
		writeFileSync(join(root, 'harness', 'notes.md'), 'keep me\n');
		const failing = {
			...interactiveReporterStub(),
			async step(label, run) {
				const value = await run();
				if (label === 'Writing the answers') throw new Error('answers failed');
				return value;
			},
		};
		await assert.rejects(init({ projectRoot: root, from: PACKAGE_DIR, reporter: failing, prompter: scriptedPrompter([]) }), /answers failed/);
		assert.equal(readText(root, 'harness/notes.md'), 'keep me\n');
		assert.equal(existsSync(join(root, 'harness', 'project.yaml')), false);
		const prompter = scriptedPrompter([]);
		await init({ projectRoot: root, from: PACKAGE_DIR, reporter: interactiveReporterStub(), prompter });
		assert.ok(prompter.asked.length > 0);
	});

	test('should ask the basics and write the answers when init runs with a prompter in an interactive reporter', async () => {
		const root = createPnpmProject();
		const prompter = scriptedPrompter([
			[/description/i, 'Sells things online.'],
			[/name/i, 'Acme Shop'],
			[/tracker/i, 'linear'],
			[/team/i, 'ACME'],
			[/prefix/i, 'ACME-'],
		]);
		await init({ projectRoot: root, from: PACKAGE_DIR, reporter: interactiveReporterStub(), prompter });
		assert.ok(prompter.asked.length > 0);
		const binding = parseYaml(readText(root, 'harness/project.yaml'));
		assert.equal(binding.product.name, 'Acme Shop');
		assert.equal(binding.product.description, 'Sells things online.');
		assert.equal(binding.tracker.team, 'ACME');
		assert.equal(binding.tracker.issue_prefix, 'ACME-');
		assert.equal(binding.toolchain.package_manager, 'pnpm');
		const checked = runCli(['check'], root);
		assert.equal(checked.status, 0, `${checked.stdout}${checked.stderr}`);
	});
});

describe('init over an existing harness and its tracker answers', () => {
	const OPERATIONS = ['read', 'children', 'find', 'set_state', 'create'];
	const FIXTURE_BINDING = parseYaml(readFileSync(join(PACKAGE_DIR, 'evals', 'fixture', 'harness', 'project.yaml'), 'utf8'));
	const FIXTURE_ONLY_READ_SUFFIX = '; its attached images are the files under tasks/<ID>/';
	const FILE_OPERATIONS = Object.fromEntries(
		OPERATIONS.map((operation) => [operation, FIXTURE_BINDING.tracker[operation].replace(FIXTURE_ONLY_READ_SUFFIX, '')]),
	);

	function interactiveReporterStub() {
		return {
			interactive: true,
			intro() {},
			async step(_label, run) {
				return run();
			},
			log() {},
			warn() {},
			error() {},
			outro() {},
			summary() {},
		};
	}

	function scriptedPrompter(script = []) {
		const asked = [];
		const answer = (kind) => async (options) => {
			asked.push({ kind, ...options });
			const match = script.find(([pattern]) => pattern.test(options.message));
			return match === undefined ? options.initialValue : match[1];
		};
		return { asked, text: answer('text'), select: answer('select'), confirm: answer('confirm') };
	}

	function askedMessages(prompter) {
		return prompter.asked.map((question) => question.message).join('\n');
	}

	function createMigratedProject(change = () => {}) {
		const root = createProjectWithoutCore();
		const file = join(root, 'harness', 'project.yaml');
		const binding = parseYaml(readFileSync(file, 'utf8'));
		for (const operation of OPERATIONS) delete binding.tracker[operation];
		change(binding);
		writeFileSync(file, stringifyYaml(binding));
		return root;
	}

	function createFreshProject() {
		const root = createTempDir('af-init-fresh');
		gitInit(root);
		writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'solo', scripts: { test: 'jest' } }));
		return root;
	}

	function readBinding(root) {
		return parseYaml(readText(root, 'harness/project.yaml'));
	}

	function initWith(root, prompter) {
		return init({ projectRoot: root, from: PACKAGE_DIR, reporter: interactiveReporterStub(), prompter });
	}

	function operationsOf(binding) {
		return Object.fromEntries(OPERATIONS.map((operation) => [operation, binding.tracker[operation]]));
	}

	function connectorOperations(name) {
		return Object.fromEntries(OPERATIONS.map((operation) => [operation, `${operation} with the ${name} connector`]));
	}

	test('should set the harness aside unchanged and write the template with the tracker answer when init runs over a binding lacking the operations', async () => {
		const root = createMigratedProject();
		const migrated = readText(root, 'harness/project.yaml');
		await initWith(root, scriptedPrompter([[/tracker/i, 'linear']]));
		assert.equal(readText(root, '.agent-factory/previous/harness/project.yaml'), migrated);
		const binding = readBinding(root);
		assert.deepEqual(operationsOf(binding), connectorOperations('Linear'));
		assert.notEqual(binding.product.name, FIXTURE_BINDING.product.name);
		assert.equal(runCli(['build'], root).status, 0);
	});

	test('should set a valid harness aside unchanged and write the template when init runs over it', async () => {
		const root = createProjectWithoutCore();
		const before = readText(root, 'harness/project.yaml');
		await initWith(root, scriptedPrompter([[/tracker/i, 'none']]));
		assert.equal(readText(root, '.agent-factory/previous/harness/project.yaml'), before);
		assert.notEqual(readText(root, 'harness/project.yaml'), before);
		assert.equal(readBinding(root).tracker.connector, 'none');
	});

	test('should ask every question as on a fresh install when init runs over a valid binding', async () => {
		const root = createProjectWithoutCore();
		const prompter = scriptedPrompter();
		await initWith(root, prompter);
		const asked = askedMessages(prompter);
		for (const pattern of [/product name/i, /product description/i, /language \(code\)/i, /language name/i, /tracker/i, /prefix/i, /base branch/i]) {
			assert.match(asked, pattern);
		}
		const name = prompter.asked.find((question) => /product name/i.test(question.message));
		assert.notEqual(name.initialValue, FIXTURE_BINDING.product.name);
		const tracker = prompter.asked.find((question) => /tracker/i.test(question.message));
		assert.equal(tracker.initialValue, 'none');
	});

	test('should leave the project untouched and not move the harness when a prompt is cancelled over a binding', async () => {
		const root = createProjectWithoutCore();
		const snapshot = () => Object.fromEntries(filesUnder(join(root, 'harness')).map((file) => [file, readFileSync(file, 'utf8')]));
		const before = snapshot();
		const cancelling = {
			async text() {
				throw new Error('init cancelled');
			},
			async select() {
				throw new Error('init cancelled');
			},
			async confirm() {
				throw new Error('init cancelled');
			},
		};
		await assert.rejects(initWith(root, cancelling), /init cancelled/);
		assert.deepEqual(snapshot(), before);
		assert.ok(!existsSync(join(root, '.agent-factory', 'previous')));
		assert.ok(!existsSync(join(root, '.agent-factory', 'core')));
	});

	test('should print no migration line for the binding when init sets aside a binding lacking a key', () => {
		const root = createProjectWithoutCore();
		const file = join(root, 'harness', 'project.yaml');
		const binding = parseYaml(readFileSync(file, 'utf8'));
		delete binding.reports.templates.doubt;
		writeFileSync(file, stringifyYaml(binding));
		const result = runCli(['init', '--from', PACKAGE_DIR], root);
		assert.equal(result.status, 0, result.stderr);
		assert.ok(!result.stdout.includes('harness/project.yaml: added'), result.stdout);
		assert.ok(existsSync(join(root, '.agent-factory', 'previous', 'harness', 'project.yaml')));
	});

	test('should set the harness aside untouched when the binding is invalid', async () => {
		const root = createMigratedProject((binding) => {
			delete binding.toolchain;
		});
		const migrated = readText(root, 'harness/project.yaml');
		await initWith(root, scriptedPrompter([[/tracker/i, 'none']]));
		assert.equal(readText(root, '.agent-factory/previous/harness/project.yaml'), migrated);
	});

	test('should ask nothing and apply no answers when a non-interactive init runs over a binding lacking the operations', async () => {
		const root = createMigratedProject();
		const migrated = readText(root, 'harness/project.yaml');
		const prompter = scriptedPrompter();
		await init({ projectRoot: root, from: PACKAGE_DIR, reporter: { ...interactiveReporterStub(), interactive: false }, prompter });
		assert.deepEqual(prompter.asked, []);
		assert.equal(readText(root, '.agent-factory/previous/harness/project.yaml'), migrated);
	});

	test('should write a file tracker when a fresh init answers none', async () => {
		const root = createFreshProject();
		const prompter = scriptedPrompter([
			[/tracker/i, 'none'],
			[/prefix/i, 'JOB-'],
		]);
		await initWith(root, prompter);
		const binding = readBinding(root);
		assert.equal(binding.tracker.name, 'Task files');
		assert.equal(binding.tracker.connector, 'none');
		assert.equal(binding.tracker.team, 'none');
		assert.equal(binding.tracker.issue_prefix, 'JOB-');
		assert.equal(binding.tracker.branch_prefix, 'job-');
		assert.deepEqual(operationsOf(binding), FILE_OPERATIONS);
		assert.doesNotMatch(readText(root, 'harness/project.yaml'), /My Tracker/);
		assert.doesNotMatch(askedMessages(prompter), /team/i);
		const prefix = prompter.asked.find((question) => /prefix/i.test(question.message));
		assert.equal(prefix.initialValue, 'TASK-');
	});

	test('should write the five connector operations when a fresh init answers a preset', async () => {
		const root = createFreshProject();
		await initWith(
			root,
			scriptedPrompter([
				[/tracker/i, 'linear'],
				[/team/i, 'ACME'],
				[/prefix/i, 'ACME-'],
			]),
		);
		const binding = readBinding(root);
		assert.equal(binding.tracker.name, 'Linear');
		assert.equal(binding.tracker.team, 'ACME');
		assert.deepEqual(operationsOf(binding), connectorOperations('Linear'));
	});

	test('should fail naming each missing key and ask and change nothing when update runs over a binding lacking the operations', () => {
		const root = createMigratedProject();
		const before = readText(root, 'harness/project.yaml');
		const result = runCli(['update', '--from', PACKAGE_DIR], root);
		assert.notEqual(result.status, 0, result.stdout);
		const output = `${result.stdout}${result.stderr}`;
		for (const operation of OPERATIONS) assert.match(output, new RegExp(`tracker\\.${operation}`));
		assert.equal(readText(root, 'harness/project.yaml'), before);
		assert.ok(!existsSync(join(root, '.agent-factory', 'previous', 'harness')));
	});
});

describe('summarizeChanges', () => {
	test('should count the renamed, removed and added changes and every change in the total', () => {
		const counts = summarizeChanges([
			'renamed a -> b',
			'removed c',
			'removed d',
			'added e',
			'updated i (previous default)',
			'rewrote f',
			'kept g (h already set)',
		]);
		assert.deepEqual(counts, { total: 7, renamed: 1, removed: 2, added: 1, updated: 1 });
	});

	test('should count nothing when there are no changes', () => {
		assert.deepEqual(summarizeChanges([]), { total: 0, renamed: 0, removed: 0, added: 0, updated: 0 });
	});
});

describe('interactive console of init and update', () => {
	function ttyConsole() {
		const stream = captureStream(true);
		const reporter = createReporter({ stream, errorStream: captureStream(true), env: {} });
		return { reporter, output: () => stripVTControlCharacters(stream.text()) };
	}

	function closingBoxText(text) {
		const lines = text.split('\n');
		const top = lines.findLastIndex((line) => /^\S\s+[-─]{5,}/.test(line));
		const bottom = lines.findIndex((line, index) => index > top && /^(\+-+\+|├─+╯)$/.test(line));
		assert.ok(top >= 0 && bottom > top, text);
		return lines
			.slice(top + 1, bottom)
			.map((line) => line.replace(/^[|│]\s*|\s*[|│]$/g, ''))
			.join(' ')
			.replace(/\s+/g, ' ');
	}

	function createProjectWithOldBinding() {
		const root = createProjectWithoutCore();
		const file = join(root, 'harness', 'project.yaml');
		const binding = parseYaml(readFileSync(file, 'utf8'));
		binding.tests.red = 'yarn red';
		binding.tests.close = 'yarn close';
		writeFileSync(file, stringifyYaml(binding));
		return root;
	}

	function acceptingPrompter() {
		const answer = async (options) => options.initialValue;
		return { text: answer, select: answer, confirm: answer };
	}

	test('should print the step tags, the check marks and the durations when update runs in a terminal', async () => {
		const { reporter, output } = ttyConsole();
		await update({ projectRoot: createProjectWithOldBinding(), from: PACKAGE_DIR, reporter });
		const text = output();
		assert.match(text, /^\S*\s+core {2}✔ Downloading the core .*\[\d+ms\]$/m);
		assert.match(text, /^\S*\s+scripts {2}✔ Preparing the scripts .*\[\d+ms\]$/m);
		assert.match(text, /^\S*\s+core {2}✔ Writing the manifest and version .*\[\d+ms\]$/m);
		assert.match(text, /^\S*\s+migrate {2}✔ Migrating configuration .*\[\d+ms\]$/m);
	});

	test('should print the migrate tag column on the grouped migration line when update runs in a terminal', async () => {
		const { reporter, output } = ttyConsole();
		await update({ projectRoot: createProjectWithOldBinding(), from: PACKAGE_DIR, reporter });
		assert.match(output(), /^\S*\s+migrate {2}2 changes · 0 renamed · 2 removed · 0 added · 0 updated$/m);
	});

	test('should print the intro with the version and the folder and the closing box with the next step when main runs update in a terminal', async () => {
		const root = createProjectWithoutCore();
		const { reporter, output } = ttyConsole();
		await main(['update', '--from', PACKAGE_DIR], root, { env: {}, reporter });
		const text = output();
		assert.match(text, /agent-factory local/);
		assert.ok(text.includes(root), text);
		assert.match(text, /\d+ files? written in \d+(ms|\.\d+s|s)/);
		assert.match(closingBoxText(text), /Next: open Claude and run \/setup, then commit harness\/, \.agent-factory\/ and the generated files/);
		assert.match(text, /Done/);
	});

	test('should put the next step inside the closing box with the files and the time when main runs update in a terminal', async () => {
		const root = createProjectWithoutCore();
		const { reporter, output } = ttyConsole();
		await main(['update', '--from', PACKAGE_DIR], root, { env: {}, reporter });
		const box = closingBoxText(output());
		assert.match(box, /\d+ files? written in/);
		assert.match(box, /Next: open Claude and run \/setup, then commit harness\/, \.agent-factory\/ and the generated files/);
	});

	test('should close update with the number of changes to decide when the migration marks one in a terminal', async () => {
		const root = createProjectWithoutCore();
		const file = join(root, 'harness', 'project.yaml');
		const binding = parseYaml(readFileSync(file, 'utf8'));
		binding.tests.red = 'yarn red';
		writeFileSync(file, stringifyYaml(binding));
		const { reporter, output } = ttyConsole();
		await main(['update', '--from', PACKAGE_DIR], root, { env: {}, reporter });
		const text = output();
		assert.match(closingBoxText(text), /Next: decide the 1 change marked «to decide» in harness\/project\.yaml, run \/setup, then commit/);
	});

	test('should print the intro without a version when main runs update in a terminal with no tag and no --from', async () => {
		const root = createProjectWithoutCore();
		const { reporter, output } = ttyConsole();
		const run = () => ({ status: 0, stdout: 'abc\trefs/tags/v9.9.9\n' });
		await main(['update'], root, { env: {}, run, reporter });
		assert.doesNotMatch(output(), /undefined/);
		assert.doesNotMatch(output(), /agent-factory \d/);
		assert.match(output(), /agent-factory/);
	});

	test('should print one line naming /setup and no intro when main runs update without a terminal', async () => {
		const root = createProjectWithoutCore();
		const stream = captureStream(false);
		const reporter = createReporter({ stream, errorStream: captureStream(false), env: {} });
		await main(['update', '--from', PACKAGE_DIR], root, { env: {}, reporter });
		assert.ok(stream.text().split('\n').includes('agent-factory update -> open Claude and run /setup'), stream.text());
		assert.doesNotMatch(stream.text(), /Next:/);
		assert.doesNotMatch(stream.text(), /agent-factory local/);
	});

	test('should group the migration in one line with the counts and no warning marker when update runs in a terminal', async () => {
		const { reporter, output } = ttyConsole();
		await update({ projectRoot: createProjectWithOldBinding(), from: PACKAGE_DIR, reporter });
		assert.match(output(), /migrate {2}2 changes · 0 renamed · 2 removed · 0 added · 0 updated/);
		assert.doesNotMatch(output(), /▲/);
	});

	test('should close init with the files written, the total time and the next step when it runs in a terminal', async () => {
		const root = createProjectWithoutCore();
		const file = join(root, 'harness', 'project.yaml');
		const binding = parseYaml(readFileSync(file, 'utf8'));
		delete binding.toolchain;
		writeFileSync(file, stringifyYaml(binding));
		const { reporter, output } = ttyConsole();
		await init({ projectRoot: root, from: PACKAGE_DIR, reporter, prompter: acceptingPrompter() });
		assert.match(output(), /\d+ files? written in \d+(ms|\.\d+s|s)/);
		assert.match(output(), /Next: open Claude and run \/setup/);
		assert.match(output(), /Done/);
	});

	test('should print the detect line with the detected values when init asks the basics in a terminal', async () => {
		const root = createProjectWithoutCore();
		const file = join(root, 'harness', 'project.yaml');
		const binding = parseYaml(readFileSync(file, 'utf8'));
		delete binding.toolchain;
		writeFileSync(file, stringifyYaml(binding));
		writeFileSync(join(root, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n");
		const { reporter, output } = ttyConsole();
		await init({ projectRoot: root, from: PACKAGE_DIR, reporter, prompter: acceptingPrompter() });
		assert.match(output(), /^\S*\s+detect {2}pnpm\b/m);
		assert.doesNotMatch(output(), /^\S*\s+detect .*(environment|vitest|jest)/im);
	});

	test('should print plain output with no escape codes and no check marks when update runs with NO_COLOR', async () => {
		const stream = captureStream(true);
		const reporter = createReporter({ stream, errorStream: captureStream(true), env: { NO_COLOR: '1' } });
		await update({ projectRoot: createProjectWithOldBinding(), from: PACKAGE_DIR, reporter });
		const text = stream.text();
		assert.equal(text.includes('\u001b'), false);
		assert.doesNotMatch(text, /✔/);
		assert.match(text, /tests\.red/);
	});

	test('should keep one line per change and no grouped migration line when update runs without a terminal', async () => {
		const stream = captureStream(false);
		const reporter = createReporter({ stream, errorStream: captureStream(false), env: {} });
		await update({ projectRoot: createProjectWithOldBinding(), from: PACKAGE_DIR, reporter });
		const text = stream.text();
		assert.match(text, /harness\/project\.yaml: .*tests\.red/);
		assert.doesNotMatch(text, /migrate {2}\d+ changes/);
		assert.doesNotMatch(text, /✔/);
		assert.equal(text.includes('\u001b'), false);
	});

	test('should send the migration to summary and not to warn when update runs with an interactive reporter', async () => {
		const summaries = [];
		const warnings = [];
		const reporter = {
			interactive: true,
			intro() {},
			async step(_label, run) {
				return run();
			},
			summary(headline, details) {
				summaries.push({ headline, details });
			},
			log() {},
			warn(line) {
				warnings.push(line);
			},
			error() {},
			outro() {},
		};
		await update({ projectRoot: createProjectWithOldBinding(), from: PACKAGE_DIR, reporter });
		assert.equal(summaries.length, 1, JSON.stringify(summaries));
		assert.match(summaries[0].headline, /2 changes · 0 renamed · 2 removed · 0 added · 0 updated/);
		assert.ok(
			summaries[0].details.some((line) => line.includes('tests.red')),
			JSON.stringify(summaries[0].details),
		);
		assert.deepEqual(
			warnings.filter((line) => line.startsWith('harness/project.yaml:')),
			[],
		);
	});

	test('should group the set-aside files in one line and close with the next step when init runs in a terminal', async () => {
		const root = createProjectWithoutCore();
		const file = join(root, 'harness', 'project.yaml');
		const binding = parseYaml(readFileSync(file, 'utf8'));
		delete binding.toolchain;
		writeFileSync(file, stringifyYaml(binding));
		writeFileSync(join(root, 'CLAUDE.md'), 'previous claude instructions\n');
		const { reporter, output } = ttyConsole();
		await init({ projectRoot: root, from: PACKAGE_DIR, reporter, prompter: acceptingPrompter() });
		assert.match(output(), /\d+ files set aside in \.agent-factory\/previous\//);
		assert.match(output(), /^\S*\s+build {2}✔ Generating the files .*\[\d+ms\]$/m);
		assert.match(output(), /open Claude and run \/setup/);
	});

	test('should print one grouped set-aside line for the colliding files when main runs update in a terminal', async () => {
		const root = projectWithCollisions();
		const { reporter, output } = ttyConsole();
		await main(['update', '--from', PACKAGE_DIR], root, { env: {}, reporter });
		const text = output();
		assert.equal(text.match(/files set aside in \.agent-factory\/previous\//g)?.length, 1, text);
		assert.match(text, /3 files set aside in \.agent-factory\/previous\//);
		assertCollisionsSetAside(root);
	});

	test('should group the set-aside declared hook and print one removed hook line when main runs update in a terminal', async () => {
		const root = projectWithDeclaredCollidingHook();
		const { reporter, output } = ttyConsole();
		await main(['update', '--from', PACKAGE_DIR], root, { env: {}, reporter });
		const text = output();
		assert.equal(text.match(/files? set aside in \.agent-factory\/previous\//g)?.length, 1, text);
		assert.match(text, /1 file set aside in \.agent-factory\/previous\//);
		assert.ok(text.includes('harness/hooks/require-report.sh'), text);
		assert.equal(text.match(/removed hook require-report/g)?.length, 1, text);
		const removedLine = text.split('\n').find((line) => line.includes('removed hook require-report'));
		assert.ok(removedLine && !removedLine.includes('▲'), text);
	});

	test('should set the whole harness aside and print no migration summary when init runs in a terminal over a binding', async () => {
		const root = createProjectWithOldBinding();
		const before = readText(root, 'harness/project.yaml');
		const { reporter, output } = ttyConsole();
		await init({ projectRoot: root, from: PACKAGE_DIR, reporter, prompter: acceptingPrompter() });
		const text = output();
		assert.equal(readText(root, '.agent-factory/previous/harness/project.yaml'), before);
		assert.doesNotMatch(text, /changes · \d+ renamed/);
		assert.doesNotMatch(text, /tests\.red/);
		assert.match(text, /open Claude and run \/setup/);
	});

	test('should print the removed hook line and one warn line per move when update runs without a terminal', () => {
		const root = projectWithDeclaredCollidingHook();
		const result = runCli(['update', '--from', PACKAGE_DIR], root);
		assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
		const lines = result.stdout.split('\n');
		assert.ok(lines.includes('harness/project.yaml: removed hook require-report'), result.stdout);
		assert.equal(movedLines(result.stdout).length, 1, result.stdout);
	});
});

describe('init cleaning up the old harness', () => {
	const DIR = 'tools/old-harness';
	const WORKFLOW = '.github/workflows/tests.yml';
	const WORKFLOW_TEXT = [
		'name: Tests',
		'on:',
		'  push:',
		'jobs:',
		'  tests:',
		'    runs-on: ubuntu-latest',
		'    steps:',
		'      - run: pnpm test',
		'      - run: pnpm harness:test',
		'',
	].join('\n');
	const OLD_BINDING = join(PACKAGE_DIR, 'evals', 'fixture', 'harness');
	const RECORD = '.agent-factory/previous/harness-cleanup.md';

	function writeProjectFile(root, file, content) {
		mkdirSync(join(root, file, '..'), { recursive: true });
		writeFileSync(join(root, file), content);
	}

	function gitAddAll(root) {
		const result = spawnSync('git', ['add', '-A'], { cwd: root, encoding: 'utf8' });
		assert.equal(result.status, 0, result.stderr);
	}

	function createOldHarnessProject({ binding = true } = {}) {
		const root = createTempDir('af-init-cleanup');
		gitInit(root);
		if (binding) cpSync(OLD_BINDING, join(root, 'harness'), { recursive: true });
		writeProjectFile(root, `${DIR}/build.mjs`, 'console.log("build");\n');
		writeProjectFile(root, `${DIR}/build.test.mjs`, 'export {};\n');
		writeProjectFile(
			root,
			'package.json',
			`${JSON.stringify(
				{
					name: 'acme',
					private: true,
					scripts: { test: 'vitest run', 'harness:build': `node ${DIR}/build.mjs`, 'harness:test': `node --test ${DIR}/*.test.mjs` },
				},
				null,
				'\t',
			)}\n`,
		);
		writeProjectFile(root, WORKFLOW, WORKFLOW_TEXT);
		gitAddAll(root);
		return root;
	}

	test('should print the cleanup lines and write the record when init sets an old harness aside', () => {
		const root = createOldHarnessProject();
		const result = runCli(['init', '--from', PACKAGE_DIR], root);
		assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
		const lines = result.stdout.split('\n');
		assert.ok(
			lines.some((line) => line.includes('rewrote harness:build')),
			result.stdout,
		);
		assert.ok(
			lines.some((line) => line.includes('removed harness:test')),
			result.stdout,
		);
		assert.ok(
			lines.some((line) => line.includes('removed step pnpm harness:test')),
			result.stdout,
		);
		assert.ok(
			lines.some((line) => line.includes(`deleted ${DIR}/build.mjs`)),
			result.stdout,
		);
		const scripts = JSON.parse(readText(root, 'package.json')).scripts;
		assert.equal(scripts['harness:build'], 'node .agent-factory/bin/build.mjs');
		assert.equal('harness:test' in scripts, false);
		assert.doesNotMatch(readText(root, WORKFLOW), /harness:test/);
		assert.ok(!existsSync(join(root, DIR)));
		const record = readText(root, RECORD);
		assert.match(record, /^## Done$/m);
		assert.match(record, /^## To decide$/m);
		assert.match(record, /removed harness:test/);
	});

	test('should change nothing in package.json or the workflows when init runs a second time', () => {
		const root = createOldHarnessProject();
		assert.equal(runCli(['init', '--from', PACKAGE_DIR], root).status, 0);
		const manifest = readText(root, 'package.json');
		const workflow = readText(root, WORKFLOW);
		const second = runCli(['init', '--from', PACKAGE_DIR], root);
		assert.equal(second.status, 0, `${second.stdout}${second.stderr}`);
		assert.equal(readText(root, 'package.json'), manifest);
		assert.equal(readText(root, WORKFLOW), workflow);
		assert.ok(!second.stdout.includes('rewrote harness:'), second.stdout);
	});

	test('should do no cleanup when init finds no old harness', () => {
		const root = createOldHarnessProject({ binding: false });
		const manifest = readText(root, 'package.json');
		const result = runCli(['init', '--from', PACKAGE_DIR], root);
		assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
		assert.equal(readText(root, 'package.json'), manifest);
		assert.equal(readText(root, WORKFLOW), WORKFLOW_TEXT);
		assert.ok(existsSync(join(root, DIR, 'build.mjs')));
		assert.ok(!existsSync(join(root, RECORD)));
	});

	test('should leave the state the C7 hidden tests expect when init runs over the C7 seed', () => {
		const root = createTempDir('af-init-c7');
		gitInit(root);
		const seed = join(PACKAGE_DIR, 'evals', 'cases', 'C7', 'seed');
		cpSync(seed, root, { recursive: true });
		cpSync(OLD_BINDING, join(root, 'harness'), { recursive: true });
		gitAddAll(root);
		const seededWorkflow = readFileSync(join(seed, '.github', 'workflows', 'tests.yml'), 'utf8');
		const result = runCli(['init', '--from', PACKAGE_DIR], root);
		assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
		const scripts = JSON.parse(readText(root, 'package.json')).scripts;
		assert.match(scripts['harness:build'], /^node \.agent-factory\/bin\/build\.mjs\b/);
		assert.match(scripts['harness:metrics'], /^node \.agent-factory\/bin\/run-metrics\.mjs\b/);
		assert.equal('harness:test' in scripts, false);
		const workflow = readText(root, WORKFLOW);
		assert.doesNotMatch(workflow, /harness:test/);
		assert.match(workflow, /pnpm test/);
		assert.equal(workflow, seededWorkflow.replace('      - run: pnpm harness:test\n', ''));
		assert.ok(!existsSync(join(root, 'scripts', 'harness')));
	});
});

describe('update in a project that ignores build and bin folders', () => {
	test('should leave no core file ignored by git when the project ignores build/ and bin/', () => {
		const root = createProjectWithoutCore();
		writeFileSync(join(root, '.gitignore'), 'build/\nbin/\n');

		const result = runCli(['update', '--from', PACKAGE_DIR], root);

		assert.equal(result.status, 0, result.stderr);

		const ignored = execFileSync('git', ['ls-files', '--others', '--ignored', '--exclude-standard', '.agent-factory'], {
			cwd: root,
			encoding: 'utf8',
		});
		assert.ok(existsSync(join(root, '.agent-factory', 'core', 'scripts', 'build', 'index.ts')));
		assert.equal(ignored, '');
	});
});

describe('update and the commands of the project', () => {
	test('should run no test and no project command when update runs', async () => {
		const root = createProjectWithoutCore();
		const file = join(root, 'harness', 'project.yaml');
		const binding = parseYaml(readFileSync(file, 'utf8'));
		for (const environment of binding.environments) {
			environment.checks = ['touch ran-check.txt'];
			for (const entry of environment.tests) Object.assign(entry, { run_file: 'touch ran-file.txt <file>' });
		}
		binding.tests.verification.dist_build = 'touch ran-build.txt';
		writeFileSync(file, stringifyYaml(binding));

		const result = runCli(['update', '--from', PACKAGE_DIR], root);

		assert.equal(result.status, 0, result.stderr);
		for (const marker of ['ran-check.txt', 'ran-file.txt', 'ran-build.txt']) assert.equal(existsSync(join(root, marker)), false, marker);
	});
});
