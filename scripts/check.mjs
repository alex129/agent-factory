import { buildManifest, checkManifest, getRepoRoot } from './build.mjs';
import { formatTermFinding, runTermCheck, TERM_CHECK_CONFIG_FILE } from './term-check.mjs';

const repoRoot = getRepoRoot();
const manifest = buildManifest(repoRoot);
const problems = checkManifest(repoRoot, manifest);

if (problems.length > 0) {
	console.error('harness:check found drift between harness/ source and generated files:');
	for (const problem of problems) console.error(`  - ${problem}`);
	console.error('Run `pnpm harness:build` and commit the regenerated files.');
	process.exit(1);
}

console.log(`harness:check ok -> ${manifest.files.length} generated files match harness/ source`);

const findings = runTermCheck(repoRoot);

if (findings.length > 0) {
	console.error('harness:check found project specifics in role or process skill sources:');
	for (const finding of findings) console.error(`  ${formatTermFinding(finding)}`);
	console.error(`Name each one through a {{project:<key>}} token or block, or add a harness word to ${TERM_CHECK_CONFIG_FILE} › allow.`);
	process.exit(1);
}

console.log('harness:check ok -> no project specifics in role or process skill sources');
