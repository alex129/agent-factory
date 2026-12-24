import { pathToFileURL } from 'node:url';
import { repositoryRoot } from '../hooks/lib/project-root.ts';
import { buildManifest, writeManifest } from './build/manifest.ts';

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const repoRoot = repositoryRoot(process.cwd());
	const manifest = buildManifest(repoRoot);
	writeManifest(repoRoot, manifest);
	console.log(`harness:build -> ${manifest.files.length} files written, retired ${manifest.deletions.join(', ')}`);
}
