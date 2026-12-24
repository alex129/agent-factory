import fs from 'node:fs';
import path from 'node:path';
import type { BuildFile } from './types.ts';

export function readText(absPath: string) {
	return fs.readFileSync(absPath, 'utf8');
}

export function readDirFiles(absDir: string, relBase: string): BuildFile[] {
	const entries: BuildFile[] = [];
	for (const name of fs.readdirSync(absDir).sort()) {
		const abs = path.join(absDir, name);
		const rel = path.posix.join(relBase, name);
		if (fs.statSync(abs).isDirectory()) {
			entries.push(...readDirFiles(abs, rel));
		} else {
			entries.push({ path: rel, content: fs.readFileSync(abs) });
		}
	}
	return entries;
}

export function markdownFilesIn(dir: string) {
	return fs.existsSync(dir) ? readDirFiles(dir, '').filter((entry) => entry.path.endsWith('.md')) : [];
}

export function textFile(path: string, text: string): BuildFile {
	return { path, content: Buffer.from(text, 'utf8') };
}
