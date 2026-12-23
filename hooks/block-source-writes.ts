import { guard, isEntry } from './lib/hook-entry.ts';
import { lenientPayload } from './lib/payload.ts';
import { decideSourceWrites } from './lib/source-writes.ts';

if (isEntry(import.meta.url)) {
	guard('block-source-writes', (input) => decideSourceWrites(lenientPayload(input), process.env, process.argv[2]));
}
