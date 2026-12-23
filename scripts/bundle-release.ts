import { rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { bundleCli, bundleEntryPoints } from './bundle.ts';

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
	const outDir = path.join(root, 'dist');
	rmSync(outDir, { recursive: true, force: true });
	bundleEntryPoints({ coreDir: root, outDir: path.join(outDir, 'bin') });
	bundleCli({ packageDir: root, outFile: path.join(outDir, 'agent-factory.mjs') });
}
