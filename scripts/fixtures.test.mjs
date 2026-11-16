import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CLI = join(PACKAGE_ROOT, 'bin', 'agent-factory.mjs');
const FIXTURES_DIR = join(PACKAGE_ROOT, 'fixtures');
const EXPECTED_DIR = 'expected';
const FIXTURE_MARKERS = {
	'sample-project': {
		environments: ['| backend |', '| web |', '| mobile |', '| shared |', '--filter backend', 'apps/backend/', 'apps/web/', 'apps/mobile/', 'packages/shared/'],
		language: ['Spanish', 'Aprendizajes en cola', 'Lista para mergear.'],
		tracker: ['Zztracker', 'zztracker-server'],
	},
	'second-project': {
		environments: ['| api |', '| site |', '--prefix services/api', 'services/api/', 'services/site/'],
		language: ['Queued learnings', 'Ready for a merge review.'],
		tracker: ['GitHub Issues'],
	},
};
const FIXTURES = Object.keys(FIXTURE_MARKERS);
const CONSUMER_FIXTURE = 'second-project';
const LEADER_OUTPUTS = ['.claude/agents/leader.md', '.codex/agents/leader.md'];
const PACKAGE_HARNESS_GATE = 'pnpm harness:build && pnpm harness:check && pnpm harness:test';
const PINNED_CLI = 'pnpm dlx github:fluxput/agent-factory#$(cat .agent-factory/version)';
const PINNED_CLI_HARNESS_GATE = `${PINNED_CLI} build && ${PINNED_CLI} check && ${PINNED_CLI} test`;
const HARNESS_ROW_PREFIX = '| harness |';
const ENVIRONMENT_CONFIG_HEADING = '## Environment Config';

const roots = [];
const builds = new Map();

function tempDir(prefix) {
	const root = mkdtempSync(join(tmpdir(), prefix));
	roots.push(root);
	return root;
}

function filesUnder(root, relativeDir = '') {
	const absolute = join(root, relativeDir);
	if (!existsSync(absolute)) return [];
	return readdirSync(absolute)
		.sort()
		.flatMap((name) => {
			const relative = relativeDir === '' ? name : `${relativeDir}/${name}`;
			return statSync(join(root, relative)).isDirectory() ? filesUnder(root, relative) : [relative];
		});
}

function builtFixture(name) {
	const build = builds.get(name);
	assert.ok(build, `${name} was not built`);
	assert.equal(build.status, 0, `the build of fixtures/${name} failed: ${build.output}`);
	return build.out;
}

before(() => {
	for (const name of FIXTURES) {
		const out = tempDir(`fixture-${name}-`);
		const result = spawnSync(process.execPath, [CLI, 'build', '--project', join(FIXTURES_DIR, name), '--out', out], { cwd: PACKAGE_ROOT, encoding: 'utf8' });
		builds.set(name, { out, status: result.status, output: `${result.stdout}\n${result.stderr}` });
	}
});

after(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

describe('fixture projects reproduce their expected outputs', () => {
	for (const name of FIXTURES) {
		test(`should build fixtures/${name} into outputs equal to its expected outputs byte for byte`, () => {
			const out = builtFixture(name);
			const expected = join(FIXTURES_DIR, name, EXPECTED_DIR);
			assert.ok(existsSync(expected), `fixtures/${name}/${EXPECTED_DIR}/ does not exist`);
			const built = filesUnder(out);
			assert.deepEqual(built, filesUnder(expected));
			assert.deepEqual(
				built.filter((relative) => !readFileSync(join(out, relative)).equals(readFileSync(join(expected, relative)))),
				[],
			);
		});
	}
});

describe('fixture projects stay apart', () => {
	for (const name of FIXTURES) {
		const other = FIXTURES.find((candidate) => candidate !== name);
		test(`should name no environment id, report language or tracker of ${other} in any output of ${name}`, () => {
			const out = builtFixture(name);
			const markers = Object.values(FIXTURE_MARKERS[other]).flat();
			const leaks = filesUnder(out).flatMap((relative) => {
				const text = readFileSync(join(out, relative), 'utf8');
				return markers.filter((marker) => text.includes(marker)).map((marker) => `${relative}: ${marker}`);
			});
			assert.deepEqual(leaks, []);
		});
	}
});

describe('leader gate of a consumer project', () => {
	test(`should name no package-only harness script gate in the leader of ${CONSUMER_FIXTURE}, which declares no harness environment`, () => {
		const out = builtFixture(CONSUMER_FIXTURE);
		assert.deepEqual(
			LEADER_OUTPUTS.filter((relative) => readFileSync(join(out, relative), 'utf8').includes(PACKAGE_HARNESS_GATE)),
			[],
		);
	});

	test(`should give the harness row of the leader of ${CONSUMER_FIXTURE} the gate that runs the pinned package CLI build, check and test`, () => {
		const out = builtFixture(CONSUMER_FIXTURE);
		const harnessRows = (relative) => {
			const lines = readFileSync(join(out, relative), 'utf8').split('\n');
			const start = lines.indexOf(ENVIRONMENT_CONFIG_HEADING);
			const end = lines.findIndex((line, index) => index > start && line.startsWith('## '));
			return lines.slice(start, end).filter((line) => line.startsWith(HARNESS_ROW_PREFIX));
		};
		assert.deepEqual(
			LEADER_OUTPUTS.map((relative) => [relative, harnessRows(relative).map((row) => row.includes(`\`${PINNED_CLI_HARNESS_GATE}\``))]),
			LEADER_OUTPUTS.map((relative) => [relative, [true]]),
		);
	});
});
