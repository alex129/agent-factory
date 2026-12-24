import { buildManifest, CORE_MANIFEST_FILE, checkBindingPlaceholders, checkManifest, INSTALLED_DIR } from '../build/index.ts';
import { loadProjectBinding } from '../project-binding.ts';
import { coreLayout } from './core-layout.ts';
import { checkCoreManifest } from './core-manifest.ts';
import { checkGenericText, checkSecuritySkill, checkSkillDescriptions, type Output, reportProblems, reportSecuritySkillProblems } from './reports.ts';
import { findSecuritySkillFindings } from './security-skill.ts';

export { findGenericTextProblems } from './generic-text.ts';
export { projectTermsOf, toolchainTermsOf } from './generic-terms.ts';
export { findSkillDescriptionProblems } from './skill-descriptions.ts';

function checkInstalledCore(repoRoot: string, output: Output) {
	const heading = `harness:check found ${INSTALLED_DIR}/ out of step with ${CORE_MANIFEST_FILE}:`;
	if (!reportProblems(checkCoreManifest(repoRoot), heading, output)) return true;
	output.error('Run `npx github:alex129/agent-factory update <the tag in .agent-factory/version>` to restore the core and the scripts.');
	return false;
}

function checkPlaceholders(repoRoot: string, output: Output) {
	const unresolved = checkBindingPlaceholders(repoRoot, loadProjectBinding(repoRoot));
	return !reportProblems(unresolved, 'harness:check found project keys the core text uses that harness/project.yaml lacks:', output);
}

function checkGeneratedFiles(repoRoot: string, output: Output) {
	const manifest = buildManifest(repoRoot);
	const problems = checkManifest(repoRoot, manifest);

	if (reportProblems(problems, 'harness:check found drift between harness/ source and generated files:', output)) {
		output.error('Run `pnpm harness:build` and commit the regenerated files.');
		reportSecuritySkillProblems(findSecuritySkillFindings(repoRoot, loadProjectBinding(repoRoot)).problems, output);
		return false;
	}

	output.log(`harness:check ok -> ${manifest.files.length} generated files match harness/ source`);
	return true;
}

export function runChecks(repoRoot: string, { log = console.log, error = console.error }: Partial<Output> = {}) {
	const layout = coreLayout(repoRoot);
	const output = { log, error };
	return (
		checkInstalledCore(repoRoot, output) &&
		checkPlaceholders(repoRoot, output) &&
		checkGeneratedFiles(repoRoot, output) &&
		checkSkillDescriptions(repoRoot, layout, output) &&
		checkGenericText(repoRoot, layout, output) &&
		checkSecuritySkill(repoRoot, output)
	);
}
