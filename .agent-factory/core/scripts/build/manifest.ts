import fs from 'node:fs';
import path from 'node:path';
import { loadProjectBinding } from '../project-binding.ts';
import { buildAgentFactoryBinding } from './binding-output.ts';
import { buildClaudeManifest } from './claude-manifest.ts';
import { buildCodexManifest } from './codex-manifest.ts';
import { readDirFiles, textFile } from './files.ts';
import type { BuildFile, Manifest } from './types.ts';

export function buildManifest(repoRoot: string): Manifest {
	const binding = loadProjectBinding(repoRoot);
	const claude = buildClaudeManifest(repoRoot, binding);
	const codex = buildCodexManifest(repoRoot, binding);
	return {
		files: [...claude.files, ...codex.files, textFile('.agent-factory/binding.json', buildAgentFactoryBinding(binding))],
		deletions: [...claude.deletions, ...codex.deletions],
		managedDirs: [...claude.managedDirs, ...codex.managedDirs],
	};
}

export function writeManifest(repoRoot: string, manifest: Manifest) {
	for (const relDir of [...manifest.deletions, ...manifest.managedDirs]) {
		fs.rmSync(path.join(repoRoot, relDir), { recursive: true, force: true });
	}
	for (const file of manifest.files) {
		const abs = path.join(repoRoot, file.path);
		fs.mkdirSync(path.dirname(abs), { recursive: true });
		fs.writeFileSync(abs, file.content);
		if (file.mode !== undefined) fs.chmodSync(abs, file.mode);
	}
}

function fileProblems(repoRoot: string, file: BuildFile) {
	const abs = path.join(repoRoot, file.path);
	if (!fs.existsSync(abs)) return [`missing: ${file.path}`];
	return fs.readFileSync(abs).equals(file.content) ? [] : [`differs: ${file.path}`];
}

function staleProblems(repoRoot: string, relDir: string, expected: Set<string>) {
	const absDir = path.join(repoRoot, relDir);
	if (!fs.existsSync(absDir)) return [];
	return readDirFiles(absDir, relDir)
		.filter((entry) => !expected.has(entry.path))
		.map((entry) => `stale: ${entry.path}`);
}

export function checkManifest(repoRoot: string, manifest: Manifest) {
	const expected = new Set(manifest.files.map((file) => file.path));
	return [
		...manifest.files.flatMap((file) => fileProblems(repoRoot, file)),
		...manifest.deletions.filter((relDir) => fs.existsSync(path.join(repoRoot, relDir))).map((relDir) => `not retired: ${relDir}`),
		...manifest.managedDirs.flatMap((relDir) => staleProblems(repoRoot, relDir, expected)),
	];
}
