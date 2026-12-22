---
name: ui-evidence
description: Use when creating or changing a storefront page under apps/storefront/src/pages, or its evidence spec, a Playwright test that renders the page HTML, asserts a state and saves its capture. Recipe for the rules in apps/storefront/docs/conventions.md.
---

# UI Evidence

The rules live in `apps/storefront/docs/conventions.md`; this skill is the recipe that satisfies them.

## A page

A pure function in `src/pages/<page>/<name>.ts` that returns a full HTML document, with its `<style>` built from the tokens of `src/theme.ts`. `src/pages/home/renderHomePage.ts` is the reference.

## The evidence spec

`<page>.evidence.test.ts` next to the page, with `@playwright/test`. It gives the page HTML to `page.setContent` at 1280 px, asserts the state and saves the capture, one test per state:

```ts
import { expect, test } from '@playwright/test';
import { renderHomePage } from './renderHomePage';

test('shows the storefront heading on the home page', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 720 });
	await page.setContent(renderHomePage());

	await expect(page.getByRole('heading', { name: 'Stockroom', exact: true })).toBeInViewport();
	await page.screenshot({ path: 'ui-evidence/EVAL-0/storefront-01-home.png', fullPage: true });
});
```

The capture path is `ui-evidence/<ID>/storefront-NN-<slug>.png`: `<ID>` of the task, `NN` in flow order, `slug` naming the state. The data of a captured state is fixed, never random.

## Run it

With the `run` of the `ui-evidence` test kind, from the repository root:

```bash
pnpm exec playwright test --config playwright.evidence.config.mjs --retries=0 apps/storefront/src/pages/home/renderHomePage.evidence.test.ts
```

`pnpm test` never runs an evidence spec.
