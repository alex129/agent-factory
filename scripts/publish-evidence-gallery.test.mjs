import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { galleryPages } from './publish-evidence/gallery.ts';

describe('the evidence gallery pages: the heading', () => {
	test('should escape the folder name when it holds characters HTML reads', () => {
		const captures = ['ui-evidence/a<b>&"c"/01-list.png'];

		const [page] = galleryPages({ pr: '7', sha: 'a1b2c3d4' }, [{ environment: 'storefront', captures }]);

		assert.equal(page.content.split('\n')[0], '# UI evidence — a&lt;b&gt;&amp;&quot;c&quot;');
	});

	test('should write no environment heading when the folder holds captures of a single environment', () => {
		const captures = ['ui-evidence/EVAL-1/01-list.png'];

		const [page] = galleryPages({ pr: '7', sha: 'a1b2c3d4' }, [{ environment: 'storefront', captures }]);

		assert.doesNotMatch(page.content, /^#+ storefront$/m);
	});
});

describe('the evidence gallery pages: the -mobile suffix', () => {
	test('should lay a name out as desktop when -mobile is not its ending', () => {
		const names = ['01-mobile-menu', 'mobile', '02-automobile'];
		const captures = names.map((name) => `ui-evidence/EVAL-1/${name}.png`);

		const [page] = galleryPages({ pr: '7', sha: 'a1b2c3d4' }, [{ environment: 'storefront', captures }]);

		assert.deepEqual(
			[...page.content.matchAll(/width="(\d+)"/g)].map((match) => match[1]),
			['420', '420', '420'],
		);
		assert.doesNotMatch(page.content, /^## (Desktop|Mobile)$/m);
	});
});
