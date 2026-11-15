import fs from 'node:fs';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { environmentsWithHarness, PROCESS_SKILLS } from './build.mjs';
import { HARNESS_ENVIRONMENT_ID, PROJECT_BINDING_FILE, renderProjectTokens, resolveBindingReferences } from './project-binding.mjs';
import { listEvalCases, listSkills, SOURCE_FOLDERS, sourceRoots } from './source-roots.mjs';

export const COLLISION_REPORT_THRESHOLD = 0.45;
export const MIN_SHOULD_TRIGGER = 5;
export const MIN_SHOULD_NOT_TRIGGER = 4;
export const TOP_POSITIONS = 3;
export const SESSION_COLUMN = 'session';
export const HARNESS_ROW = HARNESS_ENVIRONMENT_ID;
export const ROUTE_TO_NONE = 'none';
export const HAND_COPIED_THIRD_PARTY_SKILLS = ['mobile-native-feel'];
export const CASES_DIR = 'skill-evals';
export const SKILLS_DIR = 'skills';
export const SKILLS_LOCK_FILE = 'skills-lock.json';
export const CASES_KEYS = ['skill', 'column', 'should_trigger', 'should_not_trigger'];

const SKILL_FILE = 'SKILL.md';
const CASES_EXTENSION = '.yaml';
const FRONTMATTER_BLOCK = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
const DESCRIPTION_KEY_LINE = /^description:/;
const QUOTED_OR_BLOCK_SCALAR_INDICATORS = ['"', "'", '|', '>'];
const INLINE_COMMENT_MARKER = /[ \t]#/;
const COMMENT_INDICATOR = '#';
const LEADING_NODE_PROPERTIES = /^(?:[!&]\S*[ \t]+)+/;
export const DESCRIPTION_TRUNCATED_BY_COMMENT_MESSAGE =
	'description is an unquoted plain scalar containing " #"; YAML drops the rest as a comment — quote it or use a ">" block scalar';
const NAME_TOKEN_REPEATS = 3;
const MIN_TOKEN_LENGTH = 3;
const STEM_SUFFIXES = ['ally', 'ing', 'ed', 'es', 'al'];
const VOWELS = 'aeiou';

const STOPWORDS = new Set([
	'a',
	'an',
	'and',
	'any',
	'are',
	'as',
	'at',
	'be',
	'before',
	'by',
	'for',
	'from',
	'in',
	'into',
	'is',
	'it',
	'its',
	'my',
	'need',
	'needs',
	'of',
	'on',
	'or',
	'our',
	'so',
	'that',
	'the',
	'them',
	'this',
	'to',
	'use',
	'want',
	'we',
	'when',
	'with',
	'you',
	'your',
	'help',
	'me',
	'i',
	'un',
	'una',
	'unos',
	'unas',
	'con',
	'de',
	'del',
	'la',
	'el',
	'los',
	'las',
	'para',
	'que',
	'porque',
	'en',
	'mi',
	'mis',
	'quiero',
	'hacer',
	'como',
	'amb',
	'aquest',
	'aquesta',
	'els',
	'les',
	'per',
	'vull',
	'vols',
	'mas',
	'por',
	'sus',
	'pero',
	'este',
	'esta',
	'cuando',
	'sobre',
]);

export function compareNames(left, right) {
	if (left < right) return -1;
	if (left > right) return 1;
	return 0;
}

function isPlainObject(value) {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value) {
	return typeof value === 'string' && value.trim() !== '';
}

function stringOrEmpty(value) {
	return typeof value === 'string' ? value : '';
}

function violation(file, message) {
	return { file, message };
}

export function normalizePrompt(prompt) {
	return prompt.trim().toLowerCase().replace(/\s+/g, ' ');
}

function listDirectories(directory) {
	if (!fs.existsSync(directory)) return [];
	return fs
		.readdirSync(directory, { withFileTypes: true })
		.filter((entry) => entry.isDirectory())
		.map((entry) => entry.name)
		.sort(compareNames);
}

function listCasesFileNames(directory) {
	if (!fs.existsSync(directory)) return [];
	return fs
		.readdirSync(directory, { withFileTypes: true })
		.filter((entry) => entry.isFile() && entry.name.endsWith(CASES_EXTENSION))
		.map((entry) => entry.name)
		.sort(compareNames);
}

function readGeneratedBy(frontmatter) {
	const metadata = frontmatter.metadata;
	if (!isPlainObject(metadata)) return null;
	const generatedBy = metadata.generatedBy;
	if (generatedBy === undefined || generatedBy === null) return null;
	return String(generatedBy);
}

function parseFrontmatterYaml(block, relPath) {
	try {
		return parseYaml(block) ?? {};
	} catch (error) {
		throw new Error(`${relPath} has invalid YAML frontmatter: ${error.message}`);
	}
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

export function isDescriptionTruncatedByComment(frontmatterBlock) {
	const fragments = rawDescriptionFragments(frontmatterBlock);
	if (fragments.length === 0 || isQuotedOrBlockScalar(fragments[0])) return false;
	return fragments.some((fragment) => INLINE_COMMENT_MARKER.test(fragment));
}

export function parseSkillFrontmatter(markdown, relPath) {
	const block = markdown.match(FRONTMATTER_BLOCK);
	if (!block) throw new Error(`${relPath} has no frontmatter block`);
	const frontmatter = parseFrontmatterYaml(block[1], relPath);
	if (!isPlainObject(frontmatter)) throw new Error(`${relPath} frontmatter is not a mapping`);
	return {
		declaredName: stringOrEmpty(frontmatter.name),
		description: stringOrEmpty(frontmatter.description),
		descriptionTruncatedByComment: isDescriptionTruncatedByComment(block[1]),
		disableModelInvocation: frontmatter['disable-model-invocation'] === true,
		generatedBy: readGeneratedBy(frontmatter),
	};
}

export function loadSkills(repoRoot) {
	const skillsDirectory = path.join(repoRoot, SKILLS_DIR);
	return listDirectories(skillsDirectory)
		.filter((name) => fs.existsSync(path.join(skillsDirectory, name, SKILL_FILE)))
		.map((name) => {
			const relPath = `${SKILLS_DIR}/${name}/${SKILL_FILE}`;
			const markdown = fs.readFileSync(path.join(repoRoot, relPath), 'utf8');
			return { name, ...parseSkillFrontmatter(markdown, relPath) };
		});
}

export function loadLockedSkillNames(repoRoot) {
	const lockPath = path.join(repoRoot, SKILLS_LOCK_FILE);
	if (!fs.existsSync(lockPath)) return [];
	const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
	const lockedSkills = isPlainObject(lock.skills) ? lock.skills : {};
	return Object.keys(lockedSkills).sort(compareNames);
}

export function parseCasesText(text) {
	try {
		return { data: parseYaml(text), parseError: null };
	} catch (error) {
		return { data: null, parseError: error.message };
	}
}

export function loadCasesFiles(repoRoot) {
	const casesDirectory = path.join(repoRoot, CASES_DIR);
	return listCasesFileNames(casesDirectory).map((fileName) => ({
		file: `${CASES_DIR}/${fileName}`,
		baseName: fileName.slice(0, -CASES_EXTENSION.length),
		...parseCasesText(fs.readFileSync(path.join(casesDirectory, fileName), 'utf8')),
	}));
}

function listedSkillNames(environment, skillNames) {
	const listed = new Set(environment.skills.flatMap((topic) => topic.names).filter((name) => skillNames.includes(name)));
	return [...listed].sort(compareNames);
}

export function environmentRowsFromBinding(binding, skillNames) {
	return environmentsWithHarness(binding).map((environment) => ({
		name: environment.id,
		skills: listedSkillNames(environment, skillNames),
	}));
}

function readUnvalidatedProjectBinding(repoRoot) {
	const bindingPath = path.join(repoRoot, PROJECT_BINDING_FILE);
	if (!fs.existsSync(bindingPath)) throw new Error(`${PROJECT_BINDING_FILE} does not exist under ${repoRoot}`);
	const binding = parseYaml(fs.readFileSync(bindingPath, 'utf8'));
	if (!Array.isArray(binding?.environments)) throw new Error(`${PROJECT_BINDING_FILE}: environments must be a list`);
	return resolveBindingReferences(binding);
}

export function loadEnvironmentRows(repoRoot, skillNames) {
	return environmentRowsFromBinding(readUnvalidatedProjectBinding(repoRoot), skillNames);
}

function skillsNamedOutsideHarnessRow(environmentRows) {
	return new Set(environmentRows.filter((row) => row.name !== HARNESS_ROW).flatMap((row) => row.skills));
}

export function buildRoutingColumns(environmentRows, skillNames) {
	const columns = new Map(environmentRows.map((row) => [row.name, row.skills]));
	const namedOutsideHarness = skillsNamedOutsideHarnessRow(environmentRows);
	const sessionMembers = skillNames.filter((name) => !namedOutsideHarness.has(name)).sort(compareNames);
	columns.set(SESSION_COLUMN, sessionMembers);
	return columns;
}

export function notOwnedReason(skill, lockedSkillNames) {
	if (lockedSkillNames.includes(skill.name)) return `listed in ${SKILLS_LOCK_FILE}`;
	if (HAND_COPIED_THIRD_PARTY_SKILLS.includes(skill.name)) return 'hand-copied third-party skill';
	if (skill.generatedBy !== null) return `generated by ${skill.generatedBy}`;
	return null;
}

export function isOwnedSkill(skill, lockedSkillNames) {
	return notOwnedReason(skill, lockedSkillNames) === null;
}

export function needsCasesFile(skill, lockedSkillNames) {
	return isOwnedSkill(skill, lockedSkillNames) && !skill.disableModelInvocation;
}

export function buildSkillEvalsContext({ skills, lockedSkillNames, environmentRows, casesFiles }) {
	const skillNames = skills.map((skill) => skill.name).sort(compareNames);
	return {
		skills,
		skillsByName: new Map(skills.map((skill) => [skill.name, skill])),
		lockedSkillNames,
		columns: buildRoutingColumns(environmentRows, skillNames),
		casesFiles,
	};
}

function withRenderedDescription(skill, binding) {
	if (!PROCESS_SKILLS.includes(skill.name)) return skill;
	return { ...skill, description: renderProjectTokens(skill.description, binding, skill.relPath) };
}

function loadSourceSkills(roots) {
	return listSkills(roots)
		.filter((skill) => fs.existsSync(path.join(skill.dir, SKILL_FILE)))
		.map((skill) => {
			const relPath = `${skill.relDir}/${SKILL_FILE}`;
			const markdown = fs.readFileSync(path.join(skill.dir, SKILL_FILE), 'utf8');
			return { name: skill.name, relPath, casesDir: SOURCE_FOLDERS[skill.origin].cases, ...parseSkillFrontmatter(markdown, relPath) };
		});
}

function loadSourceCasesFiles(roots, binding) {
	return listEvalCases(roots).map((casesFile) => {
		const text = fs.readFileSync(casesFile.file, 'utf8');
		return {
			file: casesFile.relPath,
			baseName: casesFile.name,
			...parseCasesText(casesFile.origin === 'core' ? renderProjectTokens(text, binding, casesFile.relPath) : text),
		};
	});
}

export function loadSkillEvalsContext(projectRoot, coreRoot = projectRoot) {
	const roots = sourceRoots(projectRoot, coreRoot);
	const binding = readUnvalidatedProjectBinding(projectRoot);
	const skills = loadSourceSkills(roots).map((skill) => withRenderedDescription(skill, binding));
	const skillNames = skills.map((skill) => skill.name);
	return buildSkillEvalsContext({
		skills,
		lockedSkillNames: loadLockedSkillNames(projectRoot),
		environmentRows: loadEnvironmentRows(projectRoot, skillNames),
		casesFiles: loadSourceCasesFiles(roots, binding),
	});
}

function isReadableCasesFile(casesFile) {
	return casesFile.parseError === null && isPlainObject(casesFile.data);
}

function declaredColumnMembers(casesFile, context) {
	const column = casesFile.data.column;
	if (!isNonEmptyString(column)) return null;
	return context.columns.get(column.trim()) ?? null;
}

function validateTopLevelKeys({ file, data }) {
	const unknownKeys = Object.keys(data).filter((key) => !CASES_KEYS.includes(key));
	const missingKeys = CASES_KEYS.filter((key) => !(key in data));
	return [
		...unknownKeys.map((key) => violation(file, `unknown top-level key "${key}"`)),
		...missingKeys.map((key) => violation(file, `missing top-level key "${key}"`)),
	];
}

function validateSkillField({ file, baseName, data }) {
	if (!('skill' in data)) return [];
	if (!isNonEmptyString(data.skill)) return [violation(file, 'empty field "skill"')];
	if (data.skill.trim() === baseName) return [];
	return [violation(file, `skill "${data.skill.trim()}" does not match the file name "${baseName}"`)];
}

function validateSkillScope({ file, baseName }, context) {
	const skill = context.skillsByName.get(baseName);
	if (skill === undefined) {
		return [violation(file, `orphan cases file: no skill folder ${SOURCE_FOLDERS.core.skills}/${baseName} or ${SOURCE_FOLDERS.project.skills}/${baseName}`)];
	}
	const reason = notOwnedReason(skill, context.lockedSkillNames);
	if (reason === null) return [];
	return [violation(file, `out of scope: ${baseName} is not owned (${reason}) and must not have a cases file`)];
}

function validateColumnField(casesFile, context) {
	const { file, baseName, data } = casesFile;
	if (!('column' in data)) return [];
	if (!isNonEmptyString(data.column)) return [violation(file, 'empty field "column"')];
	const column = data.column.trim();
	const members = context.columns.get(column);
	if (members === undefined) {
		const known = [...context.columns.keys()].join(', ');
		return [violation(file, `column "${column}" is not a routing column (known: ${known})`)];
	}
	if (members.includes(baseName)) return [];
	return [violation(file, `column "${column}" does not list ${baseName}`)];
}

function validateEntryFields(file, label, entry, fields) {
	if (!isPlainObject(entry)) return [violation(file, `${label} must be a mapping`)];
	return fields.filter((field) => !isNonEmptyString(entry[field])).map((field) => violation(file, `${label}: missing or empty field "${field}"`));
}

function validateListShape(file, key, entries) {
	if (entries === undefined || Array.isArray(entries)) return [];
	return [violation(file, `${key} must be a list`)];
}

function positiveCountViolations(casesFile, entries, context) {
	const skill = context.skillsByName.get(casesFile.baseName);
	if (skill?.disableModelInvocation) {
		if (entries.length === 0) return [];
		const message = `should_trigger must be empty because ${skill.name} sets disable-model-invocation: true`;
		return [violation(casesFile.file, message)];
	}
	if (entries.length >= MIN_SHOULD_TRIGGER) return [];
	const message = `should_trigger has ${entries.length} entries; the minimum is ${MIN_SHOULD_TRIGGER}`;
	return [violation(casesFile.file, message)];
}

function validatePositiveEntries(casesFile, context) {
	const { file, data } = casesFile;
	const entries = data.should_trigger;
	if (!Array.isArray(entries)) return validateListShape(file, 'should_trigger', entries);
	return [
		...positiveCountViolations(casesFile, entries, context),
		...entries.flatMap((entry, index) => validateEntryFields(file, `should_trigger[${index}]`, entry, ['prompt', 'why'])),
	];
}

function validateRouteTo(casesFile, label, routeTo, context) {
	const { file, baseName } = casesFile;
	const target = routeTo.trim();
	if (target === ROUTE_TO_NONE) return [];
	if (target === baseName) return [violation(file, `${label}: route_to must not be the file's own skill ${baseName}`)];
	const members = declaredColumnMembers(casesFile, context);
	if (members === null) {
		if (context.skillsByName.has(target)) return [];
		return [violation(file, `${label}: route_to "${target}" is not a skill under ${SKILLS_DIR}`)];
	}
	if (members.includes(target)) return [];
	const column = casesFile.data.column.trim();
	return [violation(file, `${label}: route_to "${target}" is not a member of column "${column}"`)];
}

function validateNegativeEntry(casesFile, entry, index, context) {
	const label = `should_not_trigger[${index}]`;
	const fieldViolations = validateEntryFields(casesFile.file, label, entry, ['prompt', 'route_to', 'why']);
	if (!isPlainObject(entry) || !isNonEmptyString(entry.route_to)) return fieldViolations;
	return [...fieldViolations, ...validateRouteTo(casesFile, label, entry.route_to, context)];
}

function negativeCountViolations(file, entries) {
	if (entries.length >= MIN_SHOULD_NOT_TRIGGER) return [];
	return [violation(file, `should_not_trigger has ${entries.length} entries; the minimum is ${MIN_SHOULD_NOT_TRIGGER}`)];
}

function validateNegativeEntries(casesFile, context) {
	const { file, data } = casesFile;
	const entries = data.should_not_trigger;
	if (!Array.isArray(entries)) return validateListShape(file, 'should_not_trigger', entries);
	return [...negativeCountViolations(file, entries), ...entries.flatMap((entry, index) => validateNegativeEntry(casesFile, entry, index, context))];
}

function labelledPrompts(data, key) {
	const entries = Array.isArray(data[key]) ? data[key] : [];
	return entries
		.map((entry, index) => ({ entry, label: `${key}[${index}]` }))
		.filter(({ entry }) => isPlainObject(entry) && isNonEmptyString(entry.prompt))
		.map(({ entry, label }) => ({ label, prompt: normalizePrompt(entry.prompt), entry }));
}

function validateUniquePrompts({ file, data }) {
	const firstLabelByPrompt = new Map();
	const violations = [];
	const prompts = [...labelledPrompts(data, 'should_trigger'), ...labelledPrompts(data, 'should_not_trigger')];
	for (const { label, prompt } of prompts) {
		const firstLabel = firstLabelByPrompt.get(prompt);
		if (firstLabel === undefined) firstLabelByPrompt.set(prompt, label);
		else violations.push(violation(file, `${label}: duplicate prompt "${prompt}" (first in ${firstLabel})`));
	}
	return violations;
}

export function validateCasesFile(casesFile, context) {
	const { file } = casesFile;
	if (casesFile.parseError !== null) return [violation(file, `invalid YAML: ${casesFile.parseError}`)];
	if (!isPlainObject(casesFile.data)) return [violation(file, 'top level must be a mapping')];
	return [
		...validateTopLevelKeys(casesFile),
		...validateSkillField(casesFile),
		...validateSkillScope(casesFile, context),
		...validateColumnField(casesFile, context),
		...validatePositiveEntries(casesFile, context),
		...validateNegativeEntries(casesFile, context),
		...validateUniquePrompts(casesFile),
	];
}

function positivePromptOwners(casesFiles) {
	const ownersByPrompt = new Map();
	for (const casesFile of casesFiles.filter(isReadableCasesFile)) {
		for (const { prompt } of labelledPrompts(casesFile.data, 'should_trigger')) {
			const owners = ownersByPrompt.get(prompt) ?? [];
			if (!owners.some((owner) => owner.file === casesFile.file)) {
				owners.push({ file: casesFile.file, skill: casesFile.baseName });
			}
			ownersByPrompt.set(prompt, owners);
		}
	}
	return ownersByPrompt;
}

function sharedPositiveViolations(ownersByPrompt) {
	return [...ownersByPrompt]
		.filter(([, owners]) => owners.length > 1)
		.map(([prompt, [first, ...others]]) => {
			const otherFiles = others.map((owner) => owner.file).join(', ');
			return violation(first.file, `should_trigger prompt "${prompt}" also appears in should_trigger of ${otherFiles}`);
		});
}

function contradictoryRouteViolations(casesFile, ownersByPrompt) {
	return labelledPrompts(casesFile.data, 'should_not_trigger')
		.filter(({ entry }) => isNonEmptyString(entry.route_to))
		.flatMap(({ label, prompt, entry }) => {
			const target = entry.route_to.trim();
			return (ownersByPrompt.get(prompt) ?? [])
				.filter((owner) => owner.file !== casesFile.file && owner.skill !== target)
				.map((owner) =>
					violation(casesFile.file, `${label}: prompt "${prompt}" routes to ${target} but is a should_trigger prompt of ${owner.file}`),
				);
		});
}

export function validateCrossFilePrompts(casesFiles) {
	const ownersByPrompt = positivePromptOwners(casesFiles);
	return [
		...sharedPositiveViolations(ownersByPrompt),
		...casesFiles.filter(isReadableCasesFile).flatMap((casesFile) => contradictoryRouteViolations(casesFile, ownersByPrompt)),
	];
}

function missingCasesFileViolations(context) {
	const coveredSkills = new Set(context.casesFiles.map((casesFile) => casesFile.baseName));
	return context.skills
		.filter((skill) => needsCasesFile(skill, context.lockedSkillNames) && !coveredSkills.has(skill.name))
		.map((skill) => violation(`${skill.casesDir}/${skill.name}${CASES_EXTENSION}`, `missing cases file for owned, model-invocable skill ${skill.name}`));
}

function staleLockViolations(context) {
	return context.lockedSkillNames
		.filter((name) => !context.skillsByName.has(name))
		.map((name) => violation(SKILLS_LOCK_FILE, `${name} has no skill folder under ${SKILLS_DIR}`));
}

function truncatedDescriptionViolations(context) {
	return context.skills
		.filter((skill) => skill.descriptionTruncatedByComment === true && isOwnedSkill(skill, context.lockedSkillNames))
		.sort((left, right) => compareNames(left.name, right.name))
		.map((skill) => violation(skill.relPath, DESCRIPTION_TRUNCATED_BY_COMMENT_MESSAGE));
}

export function validateSkillEvals(context) {
	return [
		...context.casesFiles.flatMap((casesFile) => validateCasesFile(casesFile, context)),
		...validateCrossFilePrompts(context.casesFiles),
		...missingCasesFileViolations(context),
		...staleLockViolations(context),
		...truncatedDescriptionViolations(context),
	];
}

function foldDiacritics(text) {
	return text.normalize('NFD').replace(/\p{M}/gu, '');
}

function stripFirstSuffix(token) {
	const suffix = STEM_SUFFIXES.find((candidate) => token.length > candidate.length + 3 && token.endsWith(candidate));
	return suffix === undefined ? token : token.slice(0, -suffix.length);
}

function stripPlural(token) {
	return token.length > 3 && token.endsWith('s') && !token.endsWith('ss') ? token.slice(0, -1) : token;
}

function stripTrailingE(token) {
	return token.length > 4 && token.endsWith('e') ? token.slice(0, -1) : token;
}

function collapseDoubleConsonant(token) {
	const last = token[token.length - 1];
	const isDoubleConsonant = token.length > 4 && last === token[token.length - 2] && !VOWELS.includes(last);
	return isDoubleConsonant ? token.slice(0, -1) : token;
}

function replaceTrailingY(token) {
	return token.length > 3 && token.endsWith('y') ? `${token.slice(0, -1)}i` : token;
}

export function stem(token) {
	return replaceTrailingY(collapseDoubleConsonant(stripTrailingE(stripPlural(stripFirstSuffix(token)))));
}

export function tokenize(text) {
	return foldDiacritics(text.toLowerCase())
		.replace(/[^\p{L}\p{N}\s-]/gu, ' ')
		.split(/[\s-]+/)
		.filter((token) => token.length >= MIN_TOKEN_LENGTH && !STOPWORDS.has(token))
		.map(stem);
}

function termFrequencies(tokens) {
	const frequencies = new Map();
	for (const token of tokens) frequencies.set(token, (frequencies.get(token) ?? 0) + 1);
	return frequencies;
}

function weightTerms(frequencies, idf) {
	return new Map([...frequencies].map(([term, count]) => [term, count * idf(term)]));
}

export function cosine(left, right) {
	let dot = 0;
	let leftNorm = 0;
	let rightNorm = 0;
	for (const [term, weight] of left) {
		leftNorm += weight * weight;
		dot += weight * (right.get(term) ?? 0);
	}
	for (const weight of right.values()) rightNorm += weight * weight;
	if (leftNorm === 0 || rightNorm === 0) return 0;
	return dot / (Math.sqrt(leftNorm) * Math.sqrt(rightNorm));
}

function skillDocumentTokens(skill) {
	const nameTokens = tokenize(skill.name.replace(/-/g, ' '));
	const repeatedNameTokens = Array.from({ length: NAME_TOKEN_REPEATS }, () => nameTokens).flat();
	return [...repeatedNameTokens, ...tokenize(skill.description)];
}

function documentFrequencies(termsBySkill) {
	const frequencies = new Map();
	for (const terms of termsBySkill.values()) {
		for (const term of terms.keys()) frequencies.set(term, (frequencies.get(term) ?? 0) + 1);
	}
	return frequencies;
}

export function buildColumnCorpus(columnSkills) {
	const sortedSkills = [...columnSkills].sort((left, right) => compareNames(left.name, right.name));
	const termsBySkill = new Map(sortedSkills.map((skill) => [skill.name, termFrequencies(skillDocumentTokens(skill))]));
	const frequencies = documentFrequencies(termsBySkill);
	const size = termsBySkill.size;
	const idf = (term) => Math.log(1 + size / (1 + (frequencies.get(term) ?? 0)));
	const vectors = new Map([...termsBySkill].map(([name, terms]) => [name, weightTerms(terms, idf)]));
	return { idf, vectors };
}

function byScoreThenName(left, right) {
	return right.score - left.score || compareNames(left.skill, right.skill);
}

export function rankPrompt(corpus, prompt) {
	const query = weightTerms(termFrequencies(tokenize(prompt)), corpus.idf);
	return [...corpus.vectors]
		.map(([skill, vector]) => ({ skill, score: cosine(query, vector) }))
		.filter((row) => row.score > 0)
		.sort(byScoreThenName);
}

function columnCorpus(columnName, context, corpusCache) {
	const cached = corpusCache.get(columnName);
	if (cached !== undefined) return cached;
	const members = context.columns.get(columnName) ?? [];
	const corpus = buildColumnCorpus(members.map((name) => context.skillsByName.get(name)));
	corpusCache.set(columnName, corpus);
	return corpus;
}

function isRankableCasesFile(casesFile, context) {
	if (!isReadableCasesFile(casesFile) || !context.skillsByName.has(casesFile.baseName)) return false;
	const members = declaredColumnMembers(casesFile, context);
	const listsSkill = members?.includes(casesFile.baseName) === true;
	return listsSkill && Array.isArray(casesFile.data.should_trigger);
}

function rankPositivePrompts(casesFile, context, corpusCache) {
	const corpus = columnCorpus(casesFile.data.column.trim(), context, corpusCache);
	return labelledPrompts(casesFile.data, 'should_trigger').map(({ entry }) => {
		const ranked = rankPrompt(corpus, entry.prompt);
		const index = ranked.findIndex((row) => row.skill === casesFile.baseName);
		return {
			skill: casesFile.baseName,
			prompt: entry.prompt,
			position: index < 0 ? null : index,
			hit: index >= 0 && index < TOP_POSITIONS,
			top: ranked.slice(0, TOP_POSITIONS).map((row) => row.skill),
		};
	});
}

function groupMissesBySkill(results) {
	const missesBySkill = {};
	for (const result of results.filter((row) => !row.hit)) {
		missesBySkill[result.skill] = [...(missesBySkill[result.skill] ?? []), { prompt: result.prompt, position: result.position, top: result.top }];
	}
	return missesBySkill;
}

function skillsWithoutAnyHit(results) {
	const rankedSkills = [...new Set(results.map((row) => row.skill))];
	return rankedSkills.filter((skill) => !results.some((row) => row.skill === skill && row.hit)).sort(compareNames);
}

export function rankSkillEvals(context) {
	const corpusCache = new Map();
	const results = context.casesFiles
		.filter((casesFile) => isRankableCasesFile(casesFile, context))
		.flatMap((casesFile) => rankPositivePrompts(casesFile, context, corpusCache));
	const hits = results.filter((row) => row.hit).length;
	return {
		share: results.length === 0 ? 0 : hits / results.length,
		hits,
		total: results.length,
		missesBySkill: groupMissesBySkill(results),
		skillsWithoutHit: skillsWithoutAnyHit(results),
	};
}

function pairwiseScores(corpus) {
	const rows = [...corpus.vectors];
	return rows.flatMap(([a, left], leftIndex) => rows.slice(leftIndex + 1).map(([b, right]) => ({ a, b, score: cosine(left, right) })));
}

function keepStrongestPair(strongest, pair) {
	const key = `${pair.a}\u0000${pair.b}`;
	const existing = strongest.get(key);
	if (existing === undefined || pair.score > existing.score) strongest.set(key, pair);
}

function byCollisionStrength(left, right) {
	return right.score - left.score || compareNames(left.a, right.a) || compareNames(left.b, right.b);
}

function isGatedPair(pair, context) {
	return [pair.a, pair.b].some((name) => isOwnedSkill(context.skillsByName.get(name), context.lockedSkillNames));
}

export function findDescriptionCollisions(context, threshold = COLLISION_REPORT_THRESHOLD) {
	const strongest = new Map();
	const corpusCache = new Map();
	for (const column of context.columns.keys()) {
		for (const pair of pairwiseScores(columnCorpus(column, context, corpusCache))) {
			keepStrongestPair(strongest, { column, ...pair });
		}
	}
	return [...strongest.values()]
		.filter((pair) => pair.score >= threshold)
		.map((pair) => ({ ...pair, gated: isGatedPair(pair, context) }))
		.sort(byCollisionStrength);
}

export function evaluateSkillEvals(context) {
	return {
		violations: validateSkillEvals(context),
		ranking: rankSkillEvals(context),
		collisions: findDescriptionCollisions(context),
	};
}

export function runSkillEvals(projectRoot, coreRoot = projectRoot) {
	return evaluateSkillEvals(loadSkillEvalsContext(projectRoot, coreRoot));
}
