import { decideConventionWrites } from './lib/convention-writes.ts';
import { guard, isEntry } from './lib/hook-entry.ts';

if (isEntry(import.meta.url)) {
	guard('block-convention-writes', (input) => decideConventionWrites(JSON.parse(input), process.env));
}
