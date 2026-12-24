import type { ProjectBinding } from '../project-binding.ts';

const CORE_LAYOUT_PATHS = new Set([
	'roles/',
	'skills/',
	'hooks/',
	'scripts/',
	'providers/',
	'templates/',
	'bin/',
	'docs/',
	'roles.yaml',
	'README.md',
	'package.json',
	'biome.json',
	'tsconfig.json',
]);

function isCoreLayoutPath(term: string) {
	return CORE_LAYOUT_PATHS.has(term.startsWith('./') ? term.slice(2) : term);
}

function isRootPath(term: string) {
	return term === '.' || term === './';
}

export function projectTermsOf(binding: ProjectBinding) {
	const environmentTerms = binding.environments
		.flatMap((environment) => [...environment.paths, environment.docs.path])
		.filter((term) => !isCoreLayoutPath(term) && !isRootPath(term));
	return [...new Set([binding.product.name, binding.tracker.issue_prefix, binding.tracker.name, ...environmentTerms])];
}

export function toolchainTermsOf(binding: ProjectBinding) {
	return [binding.toolchain.package_manager, binding.toolchain.unit_test_runner];
}
