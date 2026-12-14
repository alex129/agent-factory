import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildManifest, CORE_DIR_NAME, checkManifest, getRepoRoot, PROCESS_SKILLS } from './build.mjs';
import { loadProjectBinding } from './project-binding.mjs';

const SKILLS_DIR = '.agents/skills';
const CORE_SKILLS_DIR = `${CORE_DIR_NAME}/skills`;
const GENERIC_ROLES_DIR = `${CORE_DIR_NAME}/roles`;
const MARKDOWN_EXTENSION = '.md';
const PROVIDERS_DIR = `${CORE_DIR_NAME}/providers`;
const YAML_EXTENSION = '.yaml';
const PATH_SEPARATOR = '/';
const SKILL_FILE = 'SKILL.md';
const FRONTMATTER_BLOCK = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
const DESCRIPTION_KEY_LINE = /^description:/;
const QUOTED_OR_BLOCK_SCALAR_INDICATORS = ['"', "'", '|', '>'];
const INLINE_COMMENT_MARKER = /[ \t]#/;
const COMMENT_INDICATOR = '#';
const LEADING_NODE_PROPERTIES = /^(?:[!&]\S*[ \t]+)+/;
const DESCRIPTION_TRUNCATED_BY_COMMENT_MESSAGE =
	'description is an unquoted plain scalar containing " #"; YAML drops the rest as a comment — quote it or use a ">" block scalar';

export function checkCoreManifest(projectRoot) {
	throw new Error(`checkCoreManifest(${projectRoot}) is not implemented`);
}

function isIndentedOrBlank(line) {
	return line.trim() === '' || /^[ \t]/.test(line);
}

function isFullLineComment(line) {
	return line.trim().startsWith(COMMENT_INDICATOR);
}

function endsPlainScalar(line) {
	return !isIndentedOrBlank(line) || isFullLineComment(line);
}

function rawDescriptionFragments(frontmatterBlock) {
	const lines = frontmatterBlock.split(/\r?\n/);
	const keyIndex = lines.findIndex((line) => DESCRIPTION_KEY_LINE.test(line));
	if (keyIndex < 0) return [];
	const firstValue = lines[keyIndex].replace(DESCRIPTION_KEY_LINE, ' ');
	const afterKey = lines.slice(keyIndex + 1);
	const continuationEnd = afterKey.findIndex(endsPlainScalar);
	const continuation = continuationEnd < 0 ? afterKey : afterKey.slice(0, continuationEnd);
	return [firstValue, ...continuation].filter((fragment) => fragment.trim() !== '');
}

function withoutNodeProperties(fragment) {
	return fragment.trim().replace(LEADING_NODE_PROPERTIES, '');
}

function isQuotedOrBlockScalar(firstFragment) {
	return QUOTED_OR_BLOCK_SCALAR_INDICATORS.includes(withoutNodeProperties(firstFragment)[0]);
}

function isDescriptionTruncatedByComment(frontmatterBlock) {
	const fragments = rawDescriptionFragments(frontmatterBlock);
	if (fragments.length === 0 || isQuotedOrBlockScalar(fragments[0])) return false;
	return fragments.some((fragment) => INLINE_COMMENT_MARKER.test(fragment));
}

function skillFileOf(skillsDir, name) {
	return path.join(skillsDir, name, SKILL_FILE);
}

function hasTruncatedDescription(skillFile) {
	const frontmatter = fs.readFileSync(skillFile, 'utf8').match(FRONTMATTER_BLOCK);
	return frontmatter !== null && isDescriptionTruncatedByComment(frontmatter[1]);
}

export function findSkillDescriptionProblems(skillsDir) {
	return fs
		.readdirSync(skillsDir, { withFileTypes: true })
		.filter((entry) => entry.isDirectory())
		.map((entry) => entry.name)
		.sort()
		.filter((name) => fs.existsSync(skillFileOf(skillsDir, name)) && hasTruncatedDescription(skillFileOf(skillsDir, name)))
		.map((name) => `${name}/${SKILL_FILE}: ${DESCRIPTION_TRUNCATED_BY_COMMENT_MESSAGE}`);
}

export function projectTermsOf(binding) {
	const environmentTerms = binding.environments.flatMap((environment) => [...environment.paths, environment.docs.path]);
	return [...new Set([binding.product.name, binding.tracker.issue_prefix, binding.tracker.name, ...environmentTerms])];
}

export function toolchainTermsOf(binding) {
	return [binding.toolchain.package_manager, binding.toolchain.unit_test_runner];
}

function markdownFilesUnder(repoRoot, relativeDir) {
	const dir = path.join(repoRoot, relativeDir);
	if (!fs.existsSync(dir)) return [];
	return fs
		.readdirSync(dir, { recursive: true })
		.filter((entry) => entry.endsWith(MARKDOWN_EXTENSION))
		.map((entry) => path.posix.join(relativeDir, entry.split(path.sep).join('/')));
}

function providerFiles(repoRoot) {
	const dir = path.join(repoRoot, PROVIDERS_DIR);
	if (!fs.existsSync(dir)) return [];
	return fs
		.readdirSync(dir)
		.filter((entry) => entry.endsWith(YAML_EXTENSION))
		.sort()
		.map((entry) => path.posix.join(PROVIDERS_DIR, entry));
}

function genericTextFiles(repoRoot) {
	const markdownFiles = [GENERIC_ROLES_DIR, ...PROCESS_SKILLS.map((name) => path.posix.join(CORE_SKILLS_DIR, name))].flatMap((dir) =>
		markdownFilesUnder(repoRoot, dir),
	);
	return [...markdownFiles, ...providerFiles(repoRoot)];
}

function escapeRegExp(text) {
	return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function pathTermMatcher(term) {
	const pathPattern = new RegExp(`${escapeRegExp(term.slice(0, -PATH_SEPARATOR.length))}(?![\\w-])`);
	return (line) => pathPattern.test(line);
}

function termMatcher(term, productName) {
	if (term.endsWith(PATH_SEPARATOR)) return pathTermMatcher(term);
	if (term !== productName) return (line) => line.includes(term);
	const lowerCaseTerm = term.toLowerCase();
	return (line) => line.toLowerCase().includes(lowerCaseTerm);
}

function wholeWordMatcher(term) {
	const wordPattern = new RegExp(`(?<!\\w)${escapeRegExp(term)}(?!\\w)`);
	return (line) => wordPattern.test(line);
}

function isRoleFile(file) {
	return file.startsWith(`${GENERIC_ROLES_DIR}${PATH_SEPARATOR}`);
}

export function findGenericTextProblems(repoRoot, binding) {
	const projectMatchers = projectTermsOf(binding).map((term) => ({ kind: 'project', term, matches: termMatcher(term, binding.product.name) }));
	const toolchainMatchers = toolchainTermsOf(binding).map((term) => ({ kind: 'toolchain', term, matches: wholeWordMatcher(term) }));
	return genericTextFiles(repoRoot).flatMap((file) => {
		const matchers = isRoleFile(file) ? [...projectMatchers, ...toolchainMatchers] : projectMatchers;
		return fs
			.readFileSync(path.join(repoRoot, file), 'utf8')
			.split(/\r?\n/)
			.flatMap((line, index) =>
				matchers.filter(({ matches }) => matches(line)).map(({ kind, term }) => `${file}:${index + 1}: names ${kind} term "${term}"`),
			);
	});
}

function main() {
	const repoRoot = getRepoRoot();
	const manifest = buildManifest(repoRoot);
	const problems = checkManifest(repoRoot, manifest);

	if (problems.length > 0) {
		console.error('harness:check found drift between harness/ source and generated files:');
		for (const problem of problems) console.error(`  - ${problem}`);
		console.error('Run `pnpm harness:build` and commit the regenerated files.');
		process.exit(1);
	}

	console.log(`harness:check ok -> ${manifest.files.length} generated files match harness/ source`);

	const descriptionProblems = [CORE_SKILLS_DIR, SKILLS_DIR].flatMap((dir) => findSkillDescriptionProblems(path.join(repoRoot, dir)));

	if (descriptionProblems.length > 0) {
		console.error(`harness:check found skill descriptions YAML truncates under ${SKILLS_DIR}/:`);
		for (const problem of descriptionProblems) console.error(`  - ${problem}`);
		process.exit(1);
	}

	console.log(`harness:check ok -> no skill description under ${SKILLS_DIR}/ is truncated by " #"`);

	const genericTextProblems = findGenericTextProblems(repoRoot, loadProjectBinding(repoRoot));

	if (genericTextProblems.length > 0) {
		console.error(
			`harness:check found project terms in generic text under ${GENERIC_ROLES_DIR}/, the process skills and ${PROVIDERS_DIR}/, or toolchain terms under ${GENERIC_ROLES_DIR}/:`,
		);
		for (const problem of genericTextProblems) console.error(`  - ${problem}`);
		console.error('Name each value with a `{{project:<key>}}` token resolved from harness/project.yaml.');
		process.exit(1);
	}

	console.log(
		`harness:check ok -> no generic text under ${GENERIC_ROLES_DIR}/, the process skills or ${PROVIDERS_DIR}/ names a project term, and none under ${GENERIC_ROLES_DIR}/ names a toolchain term`,
	);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
