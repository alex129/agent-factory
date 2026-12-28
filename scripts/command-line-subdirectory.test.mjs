import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { disposeFixtureProjects, PACKAGE_DIR } from './fixture-project.mjs';
import { appendMetrics, createRun, write } from './fixture-run/project.mjs';

after(() => disposeFixtureProjects());

const SUBDIRECTORY = 'apps/api';

const commandLine = (run, script, ...args) =>
	spawnSync(process.execPath, [join(PACKAGE_DIR, 'scripts', script), ...args], {
		cwd: join(run.root, SUBDIRECTORY),
		encoding: 'utf8',
	});

describe('a command line started from a subdirectory', () => {
	test('should read the file of ctx relative to the current directory when it is run from a subdirectory', () => {
		const run = createRun();

		const result = commandLine(run, 'context/ctx.ts', '--file', 'src/orders/legacy.ts', '--consumers');

		assert.equal(result.status, 0, result.stderr);
		assert.match(result.stdout, /^## file apps\/api\/src\/orders\/legacy\.ts$/m);
		assert.match(result.stdout, /^## consumers$/m);
	});

	test('should read the metrics and entry files relative to the current directory when run-metrics entries is run from a subdirectory', () => {
		const run = createRun();
		appendMetrics(run, 'decision d1');
		const entries = () => commandLine(run, 'run-metrics.ts', 'entries', '../../.agent-runs/metrics_none.md', 'decisions');

		const missing = entries();
		write(run.root, '.agent-runs/entry_d1.md', '### Decision: round the total\n');
		const found = entries();

		assert.equal(missing.status, 1);
		assert.equal(missing.stdout, '');
		assert.equal(missing.stderr, 'run-metrics: missing entry file entry_d1.md next to ../../.agent-runs/metrics_none.md\n');
		assert.equal(found.status, 0, found.stderr);
		assert.equal(found.stdout, '## Decisions\n\n### Decision: round the total\n');
	});
});
