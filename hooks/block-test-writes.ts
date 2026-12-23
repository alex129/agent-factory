import { guard, isEntry } from './lib/hook-entry.ts';
import { decideTestWrites } from './lib/test-writes.ts';

if (isEntry(import.meta.url)) {
	guard('block-test-writes', (input) => decideTestWrites(JSON.parse(input), process.env));
}
