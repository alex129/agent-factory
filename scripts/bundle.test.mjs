import assert from 'node:assert/strict';
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { bundleEntryPoints } from './bundle.ts';
import { createPackageCopy, createTempDir, disposeFixtureProjects, PACKAGE_DIR } from './fixture-project.mjs';

after(disposeFixtureProjects);

const ENTRY_POINTS = ['ctx.mjs', 'run-metrics.mjs'];
const HOOK_ENTRY_POINTS = [
	'block-convention-writes',
	'block-non-progress-writes',
	'block-source-writes',
	'block-test-writes',
	'block-unscoped-runs',
	'block-verification',
	'codex-dispatch',
	'danger-guard',
	'record-agent-session',
	'require-end',
	'require-report',
	'require-run-record',
	'require-verify-wrapper',
	'start-otel-receiver',
];
const MISSING_DEPENDENCY = /ERR_MODULE_NOT_FOUND|Cannot find (package|module)/;

describe('bundleEntryPoints', () => {
	function bundle() {
		const outDir = createTempDir('af-bundle');
		bundleEntryPoints({ coreDir: PACKAGE_DIR, outDir });
		return outDir;
	}

	test('should write each entry point as a file of the output directory', async () => {
		const outDir = bundle();
		for (const entry of ENTRY_POINTS) assert.ok(existsSync(join(outDir, entry)), `${entry} was not bundled`);
	});

	test('should write each core hook and the licence of its libraries under hooks/', () => {
		const outDir = bundle();
		assert.deepEqual(readdirSync(join(outDir, 'hooks')).sort(), [...HOOK_ENTRY_POINTS.map((hook) => `${hook}.mjs`), 'LICENSE.rsc-harness'].sort());
		assert.equal(
			readFileSync(join(outDir, 'hooks', 'LICENSE.rsc-harness'), 'utf8'),
			readFileSync(join(PACKAGE_DIR, 'hooks', 'lib', 'LICENSE.rsc-harness'), 'utf8'),
		);
	});

	test('should inline yaml so no bundled entry point imports it', async () => {
		const outDir = bundle();
		for (const entry of ENTRY_POINTS) {
			assert.doesNotMatch(readFileSync(join(outDir, entry), 'utf8'), /from\s*['"]yaml['"]|require\(['"]yaml['"]\)/, `${entry} imports yaml`);
		}
	});

	test('should return no warnings when the entry points build cleanly', () => {
		const outDir = createTempDir('af-bundle');
		assert.deepEqual(bundleEntryPoints({ coreDir: PACKAGE_DIR, outDir }), []);
	});

	test('should return the esbuild warnings as text and print nothing when an entry point warns', () => {
		const coreDir = createPackageCopy();
		appendFileSync(join(coreDir, 'scripts', 'diff-size.mjs'), '\nexport const duplicated = { key: 1, key: 2 };\n');
		const outDir = createTempDir('af-bundle');
		const warnings = bundleEntryPoints({ coreDir, outDir });
		assert.equal(warnings.length, 1);
		assert.match(warnings[0], /duplicate key/i);
	});

	for (const entry of ENTRY_POINTS) {
		test(`should run ${entry} with node from a directory with no node_modules`, async () => {
			const outDir = bundle();
			const isolated = createTempDir('af-isolated');
			const result = spawnSync(process.execPath, [join(outDir, entry), '--help'], { cwd: isolated, encoding: 'utf8' });
			assert.doesNotMatch(`${result.stderr}${result.stdout}`, MISSING_DEPENDENCY);
			assert.equal(result.error, undefined);
		});
	}
});
