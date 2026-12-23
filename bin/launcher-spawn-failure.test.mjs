import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { createPackageCopy, createTempDir, disposeFixtureProjects } from '../scripts/fixture-project.mjs';

after(disposeFixtureProjects);

test('should report on stderr and exit with code 1 when npx cannot be started', () => {
	const pkg = createPackageCopy();
	rmSync(join(pkg, 'dist'), { recursive: true, force: true });
	const result = spawnSync(process.execPath, [join(pkg, 'bin', 'launcher.mjs'), 'update'], {
		cwd: createTempDir('af-launch'),
		encoding: 'utf8',
		env: { ...process.env, PATH: createTempDir('af-empty-path') },
	});
	assert.equal(result.status, 1, result.stderr);
	assert.match(result.stderr, /^agent-factory: could not start: spawnSync npx ENOENT$/m);
});
