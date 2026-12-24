import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { allowedFormsMessage, decideScopedRun, loadAgentFactoryBinding } from '../hooks/lib/scoped-runs.ts';
import { soloRunTemplates } from '../hooks/lib/verify-wrapper.ts';

const roots = [];
after(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const API_RUN = 'pnpm --filter api exec vitest run [--project=<unit project>] <file>';
const WEB_RUN = 'pnpm --filter web exec jest <file>';

const binding = () => ({
	environments: [
		{ id: 'api', paths: ['apps/api/'], unit: { files: ['apps/api/src/**/*.test.ts'], run_file: API_RUN, unit_projects: ['fast'] } },
		{ id: 'web', paths: ['apps/web/'], unit: { files: ['apps/web/ui/**/*.test.tsx'], run_file: WEB_RUN } },
		{ id: 'jobs', paths: ['apps/jobs/'] },
	],
	tests: { kinds: [], verification: { package_typecheck: 'pnpm typecheck' } },
	ci: { lint_files: 'none', format_files: 'none' },
});

const withIgnoredProjectKeys = () => {
	const current = binding();
	return { ...current, tests: { ...current.tests, unit: { files: [], run_file: 'ignored <file>' } } };
};

const allowed = (command) => decideScopedRun(withIgnoredProjectKeys(), 'developer', command).allowed;

describe('the scoped unit runs of each environment', () => {
	test('should allow each environment its command for its own files only', () => {
		assert.equal(allowed('pnpm --filter api exec vitest run src/a.test.ts'), true);
		assert.equal(allowed('pnpm --filter web exec jest ui/b.test.tsx'), true);
		assert.equal(allowed('pnpm --filter api exec vitest run ui/b.test.tsx'), false);
		assert.equal(allowed('pnpm --filter web exec jest src/a.test.ts'), false);
	});

	test('should allow only the unit projects of the environment of the command', () => {
		assert.equal(allowed('pnpm --filter api exec vitest run --project=fast src/a.test.ts'), true);
		assert.equal(allowed('pnpm --filter api exec vitest run --project=slow src/a.test.ts'), false);
	});

	test('should name the command of every environment in the denial', () => {
		const message = allowedFormsMessage(withIgnoredProjectKeys(), 'developer');

		assert.ok(message.includes(API_RUN), message);
		assert.ok(message.includes(WEB_RUN), message);
		assert.ok(!message.includes('ignored'), message);
	});

	test('should treat the command of every environment as a solo run', () => {
		assert.deepEqual(soloRunTemplates(withIgnoredProjectKeys()), [API_RUN, WEB_RUN]);
	});

	test('should load a binding.json whose unit runs live in its environments', () => {
		const root = mkdtempSync(join(tmpdir(), 'scoped-'));
		roots.push(root);
		mkdirSync(join(root, '.agent-factory'));
		writeFileSync(join(root, '.agent-factory', 'binding.json'), JSON.stringify(binding()));

		assert.doesNotThrow(() => loadAgentFactoryBinding(root));
	});
});
