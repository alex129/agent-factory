import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { readDirFiles } from './files.ts';
import { CORE_MANIFEST_FILE, INSTALLED_DIR, MANIFEST_DIRS } from './layout.ts';

export function readInstalledHashes(projectRoot: string) {
	const installed = path.join(projectRoot, INSTALLED_DIR);
	const entries = MANIFEST_DIRS.filter((dir) => fs.existsSync(path.join(installed, dir)))
		.flatMap((dir) => readDirFiles(path.join(installed, dir), dir))
		.map((entry): [string, string] => [entry.path, createHash('sha256').update(entry.content).digest('hex')])
		.sort(([first], [second]) => (first < second ? -1 : 1));
	return new Map(entries);
}

export function writeCoreManifest(projectRoot: string) {
	const lines = [...readInstalledHashes(projectRoot)].map(([file, hash]) => `${hash}  ${file}`);
	fs.writeFileSync(path.join(projectRoot, CORE_MANIFEST_FILE), `${lines.join('\n')}\n`);
}
