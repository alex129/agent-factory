import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readPackageManifest(): { version: string; repository: { url: string } } {
	return JSON.parse(readFileSync(path.join(PACKAGE_DIR, 'package.json'), 'utf8'));
}

export function packageVersion() {
	return readPackageManifest().version;
}

export function repositoryUrl() {
	return readPackageManifest().repository.url;
}
