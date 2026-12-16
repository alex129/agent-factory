import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundleEntryPoints } from './bundle.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
bundleEntryPoints({ coreDir: root, outDir: path.join(root, 'dist') });
