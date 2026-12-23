import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { BuildOptions, LogLevel } from 'esbuild';

const ENTRY_POINTS = [
	'build.mjs',
	'check.mjs',
	'context/ctx.mjs',
	'run-metrics.mjs',
	'watch-run.mjs',
	'review-consolidate.mjs',
	'otel-receiver.mjs',
	'diff-size.mjs',
	'run-state.mjs',
	'orchestrate.mjs',
];
const CLI_ENTRY_POINT = 'bin/agent-factory.ts';
const DATA_FILES = ['model-prices.json'];
const SCRIPTS_DIR = 'scripts';
const NODE_TARGET = 'node22';

const load = createRequire(import.meta.url);

function loadEsbuild(): typeof import('esbuild') {
	return load('esbuild');
}

function dependenciesDir() {
	return path.dirname(path.dirname(load.resolve('yaml/package.json')));
}

function bundleOptions(logLevel: LogLevel): BuildOptions {
	return {
		bundle: true,
		format: 'esm',
		platform: 'node',
		target: NODE_TARGET,
		nodePaths: [dependenciesDir()],
		banner: { js: "import { createRequire as __createRequire } from 'node:module';\nconst require = __createRequire(import.meta.url);" },
		logLevel,
	};
}

export function bundleEntryPoints({ coreDir, outDir, logLevel = 'silent' }: { coreDir: string; outDir: string; logLevel?: LogLevel }) {
	const { buildSync, formatMessagesSync } = loadEsbuild();
	const sourcesDir = path.join(coreDir, SCRIPTS_DIR);
	mkdirSync(outDir, { recursive: true });
	const result = buildSync({
		...bundleOptions(logLevel),
		entryPoints: ENTRY_POINTS.map((entry) => path.join(sourcesDir, entry)),
		outdir: outDir,
		entryNames: '[name]',
		outExtension: { '.js': '.mjs' },
	});
	for (const file of DATA_FILES) copyFileSync(path.join(sourcesDir, file), path.join(outDir, file));
	return formatMessagesSync(result.warnings, { kind: 'warning' });
}

export function bundleCli({ packageDir, outFile }: { packageDir: string; outFile: string }) {
	loadEsbuild().buildSync({
		...bundleOptions('warning'),
		absWorkingDir: packageDir,
		entryPoints: [path.join(packageDir, CLI_ENTRY_POINT)],
		outfile: outFile,
		external: ['esbuild'],
	});
}
