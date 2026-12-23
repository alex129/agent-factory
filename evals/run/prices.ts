import { join } from 'node:path';
import { readJsonFile } from './files.ts';
import { PACKAGE_ROOT } from './paths.ts';
import type { Prices } from './types.ts';

export function readPrices(): Prices {
	return readJsonFile(join(PACKAGE_ROOT, 'scripts/model-prices.json'));
}
