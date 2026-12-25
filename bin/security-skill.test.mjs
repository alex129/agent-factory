import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { configureSecurityReview, createPackageCopy, createProject, disposeFixtureProjects, runCli } from '../scripts/fixture-project.mjs';

const NEWER_REFERENCE = '# Newer package reference\n';
const UNREGISTERED_PROBLEM = 'backend: security_review is true but no security-review skill is registered';

const MISSING_FILE_PROBLEM = 'backend: security_review is true but .agents/skills/security-review/SKILL.md does not exist';

after(disposeFixtureProjects);

describe('update of a project with the security review on and no skill', () => {
	test('should exit 1 with the check error when it has updated the core', async () => {
		const root = await createProject();
		configureSecurityReview(root);
		const from = createPackageCopy(NEWER_REFERENCE);

		const result = runCli(['update', '--from', from], root);

		assert.equal(readFileSync(join(root, '.agent-factory', 'core', 'README.md'), 'utf8'), NEWER_REFERENCE);
		assert.equal(result.status, 1, `${result.stdout}${result.stderr}`);
		assert.ok(result.stderr.includes(UNREGISTERED_PROBLEM), result.stderr);
		assert.ok(result.stderr.includes('.agent-factory/core/templates/security-review/SKILL.md'), result.stderr);
	});

	test('should exit 1 with the missing file line when role_skills lists the skill and its file does not exist', async () => {
		const root = await createProject();
		configureSecurityReview(root, { inRoleSkills: true });
		const from = createPackageCopy(NEWER_REFERENCE);

		const result = runCli(['update', '--from', from], root);

		assert.equal(readFileSync(join(root, '.agent-factory', 'core', 'README.md'), 'utf8'), NEWER_REFERENCE);
		assert.equal(result.status, 1, `${result.stdout}${result.stderr}`);
		assert.ok(result.stderr.includes(MISSING_FILE_PROBLEM), result.stderr);
		assert.ok(result.stderr.includes('.agent-factory/core/templates/security-review/SKILL.md'), result.stderr);
	});
});
