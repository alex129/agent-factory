import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { describe, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { PACKAGE_DIR } from './fixture-project.mjs';

const ENTRIES = ['orchestrate', 'run-state', 'review-consolidate', 'watch-run'];

describe('the entry files of the run engine', () => {
	for (const entry of ENTRIES) {
		test(`should export main and run nothing when ${entry} is imported`, () => {
			const url = pathToFileURL(join(PACKAGE_DIR, 'scripts', `${entry}.ts`)).href;
			const source = `const entry = await import(${JSON.stringify(url)});\nprocess.stdout.write(typeof entry.main);`;

			const result = spawnSync(process.execPath, ['--input-type=module', '--eval', source], { encoding: 'utf8' });

			assert.deepEqual({ status: result.status, stdout: result.stdout, stderr: result.stderr }, { status: 0, stdout: 'function', stderr: '' });
		});
	}
});

const PACKAGE_ENTRIES = ['build', 'check', 'run-metrics', 'otel-' + 'receiver', 'context/ctx'];

describe('the other entry files of the package', () => {
	for (const entry of PACKAGE_ENTRIES) {
		test(`should run nothing when ${entry} is imported`, () => {
			const url = pathToFileURL(join(PACKAGE_DIR, 'scripts', `${entry}.ts`)).href;
			const source = `await import(${JSON.stringify(url)});`;

			const result = spawnSync(process.execPath, ['--input-type=module', '--eval', source], { encoding: 'utf8' });

			assert.deepEqual({ status: result.status, stdout: result.stdout, stderr: result.stderr }, { status: 0, stdout: '', stderr: '' });
		});
	}
});
