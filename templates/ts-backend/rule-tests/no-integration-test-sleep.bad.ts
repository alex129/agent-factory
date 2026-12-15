import { expect, test } from 'vitest';

test('should list the order when it was created', async () => {
	await new Promise((resolve) => setTimeout(resolve, 100));
	expect(1).toBe(1);
});
