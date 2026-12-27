import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { BuildOptions, LogLevel } from 'esbuild';

const ENTRY_POINTS = [
	'build.ts',
	'check.ts',
	'context/ctx.ts',
	'run-metrics.ts',
	'watch-run.ts',
	'review-consolidate.ts',
	'otel-receiver.ts',
	'diff-size.ts',
	'run-state.ts',
	'orchestrate.ts',
	'probe-tests.ts',
	'publish-evidence.ts',
	'refs.ts',
];
const HOOK_ENTRY_POINTS = [
	'block-convention-writes.ts',
	'block-non-progress-writes.ts',
	'block-source-writes.ts',
	'block-test-writes.ts',
	'block-unscoped-runs.ts',
	'block-verification.ts',
	'codex-dispatch.ts',
	'danger-guard.ts',
	'record-agent-session.ts',
	'require-end.ts',
	'require-report.ts',
	'require-run-record.ts',
	'require-verify-wrapper.ts',
	'start-otel-receiver.ts',
];
const HOOKS_DIR = 'hooks';
const HOOK_LICENSE = 'LICENSE.rsc-harness';
const CLI_ENTRY_POINT = 'bin/agent-factory.ts';
const DATA_FILES = ['model-prices.json'];
const SCRIPTS_DIR = 'scripts';
const NODE_TARGET = 'node22';

const load = createRequire(import.meta.url);

function loadEsbuild(): typeof import('esbuild') {
	return load('esbuild');
}

function dependenciesDirOf(specifier: string, scope: string) {
	const resolved = load.resolve(specifier);
	return resolved.slice(0, resolved.lastIndexOf(`${path.sep}${scope}${path.sep}`));
}

function dependenciesDirs() {
	return [dependenciesDirOf('yaml/package.json', 'yaml'), dependenciesDirOf('@modelcontextprotocol/sdk/client/index.js', '@modelcontextprotocol')];
}

function bundleOptions(logLevel: LogLevel): BuildOptions {
	return {
		bundle: true,
		format: 'esm',
		platform: 'node',
		target: NODE_TARGET,
		nodePaths: dependenciesDirs(),
		banner: { js: "import { createRequire as __createRequire } from 'node:module';\nconst require = __createRequire(import.meta.url);" },
		logLevel,
	};
}

function entryBuild(sourcesDir: string, entries: string[], outDir: string, logLevel: LogLevel) {
	return loadEsbuild().buildSync({
		...bundleOptions(logLevel),
		entryPoints: entries.map((entry) => path.join(sourcesDir, entry)),
		outdir: outDir,
		entryNames: '[name]',
		outExtension: { '.js': '.mjs' },
	});
}

export function bundleEntryPoints({ coreDir, outDir, logLevel = 'silent' }: { coreDir: string; outDir: string; logLevel?: LogLevel }) {
	const sourcesDir = path.join(coreDir, SCRIPTS_DIR);
	const hookSourcesDir = path.join(coreDir, HOOKS_DIR);
	const hooksOutDir = path.join(outDir, HOOKS_DIR);
	mkdirSync(hooksOutDir, { recursive: true });
	const results = [entryBuild(sourcesDir, ENTRY_POINTS, outDir, logLevel), entryBuild(hookSourcesDir, HOOK_ENTRY_POINTS, hooksOutDir, logLevel)];
	for (const file of DATA_FILES) copyFileSync(path.join(sourcesDir, file), path.join(outDir, file));
	copyFileSync(path.join(hookSourcesDir, 'lib', HOOK_LICENSE), path.join(hooksOutDir, HOOK_LICENSE));
	return loadEsbuild().formatMessagesSync(
		results.flatMap((result) => result.warnings),
		{ kind: 'warning' },
	);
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
