import fs from 'node:fs';
import path from 'node:path';
import {
	buildManifest,
	CORE_MANIFEST_FILE,
	checkBindingPlaceholders,
	checkManifest,
	coreDirOf,
	coreTextDirectories,
	INSTALLED_CORE_DIR,
	INSTALLED_DIR,
	markdownFilesIn,
	readInstalledHashes,
} from '../build.mjs';
import { loadProjectBinding } from '../project-binding.mjs';
import { linterExclusionNotice } from './linter-exclusion.mjs';
import { findSecuritySkillFindings } from './security-skill.mjs';

const SKILLS_DIR = '.agents/skills';
const SECURITY_SKILL_FIX =
	"Run `/setup`, which creates the `security-review` skill from the code and registers it. Or fix it by hand: create `.agents/skills/security-review/SKILL.md` from `.agent-factory/core/templates/security-review/SKILL.md` (or rename your security skill to `security-review` when it has another name), list it in `role_skills.reviewer-security` and in the environment's `skills`, or set `security_review: false`; then run the build.";
const YAML_EXTENSION = '.yaml';
const MANIFEST_LINE = /^([0-9a-f]{64}) {2}(.+)$/;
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

function readManifestHashes(manifestFile) {
	return new Map(
		fs
			.readFileSync(manifestFile, 'utf8')
			.split('\n')
			.map((line) => line.match(MANIFEST_LINE))
			.filter((match) => match !== null)
			.map((match) => [match[2], match[1]]),
	);
}

export function checkCoreManifest(projectRoot) {
	const installedDir = path.join(projectRoot, INSTALLED_CORE_DIR);
	if (!fs.existsSync(installedDir)) return [];
	const manifestFile = path.join(projectRoot, CORE_MANIFEST_FILE);
	if (!fs.existsSync(manifestFile)) return [`${CORE_MANIFEST_FILE} is missing`];
	const expected = readManifestHashes(manifestFile);
	const actual = readInstalledHashes(projectRoot);
	const problems = [];
	for (const [file, hash] of expected) {
		if (!actual.has(file)) problems.push(`${INSTALLED_DIR}/${file} is missing but ${CORE_MANIFEST_FILE} lists it`);
		else if (actual.get(file) !== hash) problems.push(`${INSTALLED_DIR}/${file} differs from ${CORE_MANIFEST_FILE}`);
	}
	for (const file of actual.keys()) {
		if (!expected.has(file)) problems.push(`${INSTALLED_DIR}/${file} is not listed in ${CORE_MANIFEST_FILE}`);
	}
	return problems;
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
	if (!fs.existsSync(skillsDir)) return [];
	return fs
		.readdirSync(skillsDir, { withFileTypes: true })
		.filter((entry) => entry.isDirectory())
		.map((entry) => entry.name)
		.sort()
		.filter((name) => fs.existsSync(skillFileOf(skillsDir, name)) && hasTruncatedDescription(skillFileOf(skillsDir, name)))
		.map((name) => `${name}/${SKILL_FILE}: ${DESCRIPTION_TRUNCATED_BY_COMMENT_MESSAGE}`);
}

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

function isCoreLayoutPath(term) {
	return CORE_LAYOUT_PATHS.has(term.startsWith('./') ? term.slice(2) : term);
}

function isRootPath(term) {
	return term === '.' || term === './';
}

export function projectTermsOf(binding) {
	const environmentTerms = binding.environments
		.flatMap((environment) => [...environment.paths, environment.docs.path])
		.filter((term) => !isCoreLayoutPath(term) && !isRootPath(term));
	return [...new Set([binding.product.name, binding.tracker.issue_prefix, binding.tracker.name, ...environmentTerms])];
}

export function toolchainTermsOf(binding) {
	return [binding.toolchain.package_manager, binding.toolchain.unit_test_runner];
}

function markdownFilesUnder(repoRoot, relativeDir) {
	return markdownFilesIn(path.join(repoRoot, relativeDir)).map((entry) => path.posix.join(relativeDir, entry.path));
}

function coreLayout(repoRoot) {
	const coreDir = path.relative(repoRoot, coreDirOf(repoRoot)).split(path.sep).join(PATH_SEPARATOR);
	return {
		skills: path.posix.join(coreDir, 'skills'),
		roles: path.posix.join(coreDir, 'roles'),
		providers: path.posix.join(coreDir, 'providers'),
	};
}

function providerFiles(repoRoot, providersDir) {
	const dir = path.join(repoRoot, providersDir);
	if (!fs.existsSync(dir)) return [];
	return fs
		.readdirSync(dir)
		.filter((entry) => entry.endsWith(YAML_EXTENSION))
		.sort()
		.map((entry) => path.posix.join(providersDir, entry));
}

function genericTextFiles(repoRoot, layout) {
	const markdownFiles = coreTextDirectories(layout.roles, layout.skills, path.posix.join).flatMap((dir) => markdownFilesUnder(repoRoot, dir));
	return [...markdownFiles, ...providerFiles(repoRoot, layout.providers)];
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

export function findGenericTextProblems(repoRoot, binding) {
	const layout = coreLayout(repoRoot);
	const projectMatchers = projectTermsOf(binding).map((term) => ({ kind: 'project', term, matches: termMatcher(term, binding.product.name) }));
	const toolchainMatchers = toolchainTermsOf(binding).map((term) => ({ kind: 'toolchain', term, matches: wholeWordMatcher(term) }));
	return genericTextFiles(repoRoot, layout).flatMap((file) => {
		const matchers = file.startsWith(`${layout.roles}${PATH_SEPARATOR}`) ? [...projectMatchers, ...toolchainMatchers] : projectMatchers;
		return fs
			.readFileSync(path.join(repoRoot, file), 'utf8')
			.split(/\r?\n/)
			.flatMap((line, index) =>
				matchers.filter(({ matches }) => matches(line)).map(({ kind, term }) => `${file}:${index + 1}: names ${kind} term "${term}"`),
			);
	});
}

export function runChecks(repoRoot, { log = console.log, error = console.error } = {}) {
	const layout = coreLayout(repoRoot);
	const coreProblems = checkCoreManifest(repoRoot);

	if (coreProblems.length > 0) {
		error(`harness:check found ${INSTALLED_DIR}/ out of step with ${CORE_MANIFEST_FILE}:`);
		for (const problem of coreProblems) error(`  - ${problem}`);
		error('Run `npx github:alex129/agent-factory update <the tag in .agent-factory/version>` to restore the core and the scripts.');
		return false;
	}

	const unresolved = checkBindingPlaceholders(repoRoot, loadProjectBinding(repoRoot));

	if (unresolved.length > 0) {
		error('harness:check found project keys the core text uses that harness/project.yaml lacks:');
		for (const problem of unresolved) error(`  - ${problem}`);
		return false;
	}

	const manifest = buildManifest(repoRoot);
	const problems = checkManifest(repoRoot, manifest);

	if (problems.length > 0) {
		error('harness:check found drift between harness/ source and generated files:');
		for (const problem of problems) error(`  - ${problem}`);
		error('Run `pnpm harness:build` and commit the regenerated files.');
		reportSecuritySkillProblems(findSecuritySkillFindings(repoRoot, loadProjectBinding(repoRoot)).problems, error);
		return false;
	}

	log(`harness:check ok -> ${manifest.files.length} generated files match harness/ source`);

	const descriptionProblems = [layout.skills, SKILLS_DIR].flatMap((dir) => findSkillDescriptionProblems(path.join(repoRoot, dir)));

	if (descriptionProblems.length > 0) {
		error(`harness:check found skill descriptions YAML truncates under ${SKILLS_DIR}/:`);
		for (const problem of descriptionProblems) error(`  - ${problem}`);
		return false;
	}

	log(`harness:check ok -> no skill description under ${SKILLS_DIR}/ is truncated by " #"`);

	if (!checkGenericText(repoRoot, layout, { log, error })) return false;

	return checkSecuritySkill(repoRoot, { log, error });
}

function reportSecuritySkillProblems(problems, error) {
	if (problems.length === 0) return false;
	error('harness:check found environments whose security review lacks its skill:');
	for (const problem of problems) error(`  - ${problem}`);
	error(SECURITY_SKILL_FIX);
	return true;
}

function checkSecuritySkill(repoRoot, { log, error }) {
	const { problems, notices } = findSecuritySkillFindings(repoRoot, loadProjectBinding(repoRoot));

	if (reportSecuritySkillProblems(problems, error)) return false;

	for (const notice of [linterExclusionNotice(repoRoot), ...notices].filter((line) => line !== undefined)) log(notice);
	return true;
}

function checkGenericText(repoRoot, layout, { log, error }) {
	const genericTextProblems = findGenericTextProblems(repoRoot, loadProjectBinding(repoRoot));

	if (genericTextProblems.length > 0) {
		error(
			`harness:check found project terms in generic text under ${layout.roles}/, the process skills and ${layout.providers}/, or toolchain terms under ${layout.roles}/:`,
		);
		for (const problem of genericTextProblems) error(`  - ${problem}`);
		error('Name each value with a `{{project:<key>}}` token resolved from harness/project.yaml.');
		return false;
	}

	log(
		`harness:check ok -> no generic text under ${layout.roles}/, the process skills or ${layout.providers}/ names a project term, and none under ${layout.roles}/ names a toolchain term`,
	);
	return true;
}
