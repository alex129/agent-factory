import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { buildSync, formatMessagesSync } from 'esbuild';

const ENTRY_POINTS = [
	'build',
	'check',
	'context/ctx',
	'run-metrics',
	'watch-run',
	'review-consolidate',
	'otel-receiver',
	'diff-size',
	'run-state',
	'orchestrate',
].map((entry) => `${entry}.mjs`);
const DATA_FILES = ['model-prices.json'];
const SCRIPTS_DIR = 'scripts';
const NODE_TARGET = 'node22';

function dependenciesDir() {
	return path.dirname(path.dirname(createRequire(import.meta.url).resolve('yaml/package.json')));
}

export function bundleEntryPoints({ coreDir, outDir, logLevel = 'silent' }) {
	const sourcesDir = path.join(coreDir, SCRIPTS_DIR);
	mkdirSync(outDir, { recursive: true });
	const result = buildSync({
		entryPoints: ENTRY_POINTS.map((entry) => path.join(sourcesDir, entry)),
		outdir: outDir,
		entryNames: '[name]',
		bundle: true,
		format: 'esm',
		platform: 'node',
		target: NODE_TARGET,
		outExtension: { '.js': '.mjs' },
		nodePaths: [dependenciesDir()],
		banner: { js: "import { createRequire as __createRequire } from 'node:module';\nconst require = __createRequire(import.meta.url);" },
		logLevel,
	});
	for (const file of DATA_FILES) copyFileSync(path.join(sourcesDir, file), path.join(outDir, file));
	return formatMessagesSync(result.warnings, { kind: 'warning' });
}
