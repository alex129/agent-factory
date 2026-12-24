import fs from 'node:fs';
import path from 'node:path';
import { CORE_MANIFEST_FILE, INSTALLED_CORE_DIR, INSTALLED_DIR, readInstalledHashes } from '../build/index.ts';

const MANIFEST_LINE = /^([0-9a-f]{64}) {2}(.+)$/;

function readManifestHashes(manifestFile: string) {
	return new Map(
		fs
			.readFileSync(manifestFile, 'utf8')
			.split('\n')
			.map((line) => line.match(MANIFEST_LINE))
			.filter((match) => match !== null)
			.map((match) => [match[2], match[1]]),
	);
}

function listedProblem(file: string, hash: string, actual: Map<string, string>) {
	if (!actual.has(file)) return [`${INSTALLED_DIR}/${file} is missing but ${CORE_MANIFEST_FILE} lists it`];
	return actual.get(file) === hash ? [] : [`${INSTALLED_DIR}/${file} differs from ${CORE_MANIFEST_FILE}`];
}

export function checkCoreManifest(projectRoot: string) {
	const installedDir = path.join(projectRoot, INSTALLED_CORE_DIR);
	if (!fs.existsSync(installedDir)) return [];
	const manifestFile = path.join(projectRoot, CORE_MANIFEST_FILE);
	if (!fs.existsSync(manifestFile)) return [`${CORE_MANIFEST_FILE} is missing`];
	const expected = readManifestHashes(manifestFile);
	const actual = readInstalledHashes(projectRoot);
	const unlisted = [...actual.keys()].filter((file) => !expected.has(file));
	return [
		...[...expected].flatMap(([file, hash]) => listedProblem(file, hash, actual)),
		...unlisted.map((file) => `${INSTALLED_DIR}/${file} is not listed in ${CORE_MANIFEST_FILE}`),
	];
}
