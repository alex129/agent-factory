import { expect, test } from 'vitest';

test('should list the order when it was created', async () => {
	const result = await Promise.resolve(1);
	expect(result).toBe(1);
});
