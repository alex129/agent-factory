import { buildManifest, checkManifest, PACKAGE_ROOT } from './build.mjs';
import { formatTermFinding, runTermCheck, TERM_CHECK_CONFIG_FILE } from './term-check.mjs';

export function runCheck(projectRoot, coreRoot = PACKAGE_ROOT) {
	const manifest = buildManifest(projectRoot, coreRoot);
	const problems = checkManifest(projectRoot, manifest);
	if (problems.length > 0) {
		throw new Error(
			[
				'drift between the core and the generated files:',
				...problems.map((problem) => `  - ${problem}`),
				'Run `agent-factory build` and commit the regenerated files.',
			].join('\n'),
		);
	}
	console.log(`agent-factory check ok -> ${manifest.files.length} generated files match the core`);

	const findings = runTermCheck(projectRoot, coreRoot);
	if (findings.length > 0) {
		throw new Error(
			[
				'project specifics in role or process skill sources:',
				...findings.map((finding) => `  ${formatTermFinding(finding)}`),
				`Name each one through a {{project:<key>}} token or block, or add a harness word to ${TERM_CHECK_CONFIG_FILE} › allow.`,
			].join('\n'),
		);
	}
	console.log('agent-factory check ok -> no project specifics in role or process skill sources');
}
