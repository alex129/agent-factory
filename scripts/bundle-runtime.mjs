import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { PACKAGE_ROOT, RUNTIME_BUNDLES_DIR, RUNTIME_SCRIPTS } from './build.mjs';

const CONTEXT_COMMAND = 'ctx.mjs';
const CONTEXT_COMMAND_SOURCE = 'scripts/context/ctx.mjs';
const REQUIRE_BANNER = "import { createRequire as createRuntimeRequire } from 'node:module';\nconst require = createRuntimeRequire(import.meta.url);";

function entryOf(name) {
	return name === CONTEXT_COMMAND ? CONTEXT_COMMAND_SOURCE : `scripts/${name}`;
}

async function bundleRuntime() {
	const outDir = path.join(PACKAGE_ROOT, RUNTIME_BUNDLES_DIR);
	fs.rmSync(outDir, { recursive: true, force: true });
	for (const name of RUNTIME_SCRIPTS) {
		await build({
			absWorkingDir: PACKAGE_ROOT,
			entryPoints: [entryOf(name)],
			outfile: path.join(outDir, name),
			bundle: true,
			platform: 'node',
			format: 'esm',
			target: 'node22',
			banner: { js: REQUIRE_BANNER },
			logLevel: 'warning',
		});
	}
	console.log(`bundle-runtime -> ${RUNTIME_SCRIPTS.length} bundles written under ${RUNTIME_BUNDLES_DIR}`);
}

await bundleRuntime();
