import { guard, isEntry } from './lib/hook-entry.ts';
import { decideNonProgressWrites } from './lib/non-progress-writes.ts';
import { parsePayload } from './lib/payload.ts';

if (isEntry(import.meta.url)) {
	guard('block-non-progress-writes', (input) => decideNonProgressWrites(parsePayload(input), process.env));
}
