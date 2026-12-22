import { defineConfig } from '@playwright/test';

export default defineConfig({
	testMatch: 'apps/storefront/src/**/*.evidence.test.ts',
	outputDir: 'node_modules/.cache/playwright',
});
