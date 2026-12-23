import { guard, isEntry } from './lib/hook-entry.ts';
import { decideVerifyWrapper } from './lib/require-verify-wrapper.ts';

if (isEntry(import.meta.url)) {
	guard('require-verify-wrapper', (input) => decideVerifyWrapper(JSON.parse(input), process.env));
}
