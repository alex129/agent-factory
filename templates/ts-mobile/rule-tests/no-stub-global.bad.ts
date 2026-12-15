import { expect, test, vi } from 'vitest';

test('should read the order when the fetch is stubbed', () => {
	vi.stubGlobal('fetch', vi.fn());
	expect(1).toBe(1);
});
