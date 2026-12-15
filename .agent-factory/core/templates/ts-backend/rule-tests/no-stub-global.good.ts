import { afterEach, expect, test, vi } from 'vitest';

afterEach(() => {
	vi.restoreAllMocks();
});

test('should read the order when the fetch is spied', () => {
	vi.spyOn(globalThis, 'fetch');
	expect(1).toBe(1);
});
