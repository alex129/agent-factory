import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { prepareRun } from './run/prepare.ts';
import { hasFinishedSession } from './run/records.ts';

const workdir = mkdtempSync(join(tmpdir(), 'eval-plain-'));

after(() => rmSync(workdir, { recursive: true, force: true }));

test('should count the session as finished when its report carries no is_error', () => {
	mkdirSync(join(workdir, '.agent-runs'), { recursive: true });
	writeFileSync(join(workdir, '.agent-runs/usage.json'), JSON.stringify({ duration_ms: 1, total_cost_usd: 1, modelUsage: {} }));
	assert.equal(hasFinishedSession(workdir), true);
});

test('should fail naming the case when a plain run is requested with no argv and a case of another kind', async () => {
	await assert.rejects(() => prepareRun({ commit: 'HEAD', plain: true, caseIds: ['C6'], repo: join(workdir, 'no-repo') }), /C6 is of kind setup/);
});
