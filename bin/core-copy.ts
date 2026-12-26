import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import type { LogLevel } from 'esbuild';
import { INSTALLED_CORE_DIR } from '../scripts/build/index.ts';

export const CORE_ENTRIES = ['roles', 'providers', 'skills', 'scripts', 'templates', 'roles.yaml', 'defaults.yaml'];
const CORE_README = 'README.md';
const REFERENCE_DOC = path.join('docs', 'reference.md');
const PREBUILT_DIR = path.join('dist', 'bin');
const NOT_CORE_FILES = ['bundle.ts', 'bundle-release.ts', 'fixture-project.mjs', 'fixture-run', 'node_modules'];
const TEST_FILE_SUFFIX = '.test.mjs';

function isCoreSource(source: string) {
	const name = path.basename(source);
	return !name.endsWith(TEST_FILE_SUFFIX) && !NOT_CORE_FILES.includes(name);
}

export function writeCore(source: string, projectRoot: string) {
	const coreDir = path.join(projectRoot, INSTALLED_CORE_DIR);
	rmSync(coreDir, { recursive: true, force: true });
	mkdirSync(coreDir, { recursive: true });
	for (const entry of CORE_ENTRIES) {
		cpSync(path.join(source, entry), path.join(coreDir, entry), {
			recursive: true,
			filter: isCoreSource,
		});
	}
	if (existsSync(path.join(source, REFERENCE_DOC))) cpSync(path.join(source, REFERENCE_DOC), path.join(coreDir, CORE_README));
}

interface Scripts {
	source: string;
	binDir: string;
	usePrebuilt: boolean;
	logLevel: LogLevel;
}

export async function writeScripts({ source, binDir, usePrebuilt, logLevel }: Scripts) {
	rmSync(binDir, { recursive: true, force: true });
	const prebuilt = path.join(source, PREBUILT_DIR);
	if (usePrebuilt && existsSync(prebuilt)) {
		cpSync(prebuilt, binDir, { recursive: true });
		return [];
	}
	const { bundleEntryPoints } = await import('../scripts/bundle.ts');
	return bundleEntryPoints({ coreDir: source, outDir: binDir, logLevel });
}
