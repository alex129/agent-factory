import { buildManifest, checkManifest, getRepoRoot } from './build.mjs';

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
