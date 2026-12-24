import fs from 'node:fs';
import path from 'node:path';

const SKILL_FILE = 'SKILL.md';
const FRONTMATTER_BLOCK = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
const DESCRIPTION_KEY_LINE = /^description:/;
const QUOTED_OR_BLOCK_SCALAR_INDICATORS = ['"', "'", '|', '>'];
const INLINE_COMMENT_MARKER = /[ \t]#/;
const COMMENT_INDICATOR = '#';
const LEADING_NODE_PROPERTIES = /^(?:[!&]\S*[ \t]+)+/;
const DESCRIPTION_TRUNCATED_BY_COMMENT_MESSAGE =
	'description is an unquoted plain scalar containing " #"; YAML drops the rest as a comment — quote it or use a ">" block scalar';

function isIndentedOrBlank(line: string) {
	return line.trim() === '' || /^[ \t]/.test(line);
}

function isFullLineComment(line: string) {
	return line.trim().startsWith(COMMENT_INDICATOR);
}

function endsPlainScalar(line: string) {
	return !isIndentedOrBlank(line) || isFullLineComment(line);
}

function rawDescriptionFragments(frontmatterBlock: string) {
	const lines = frontmatterBlock.split(/\r?\n/);
	const keyIndex = lines.findIndex((line) => DESCRIPTION_KEY_LINE.test(line));
	if (keyIndex < 0) return [];
	const firstValue = lines[keyIndex].replace(DESCRIPTION_KEY_LINE, ' ');
	const afterKey = lines.slice(keyIndex + 1);
	const continuationEnd = afterKey.findIndex(endsPlainScalar);
	const continuation = continuationEnd < 0 ? afterKey : afterKey.slice(0, continuationEnd);
	return [firstValue, ...continuation].filter((fragment) => fragment.trim() !== '');
}

function withoutNodeProperties(fragment: string) {
	return fragment.trim().replace(LEADING_NODE_PROPERTIES, '');
}

function isQuotedOrBlockScalar(firstFragment: string) {
	return QUOTED_OR_BLOCK_SCALAR_INDICATORS.includes(withoutNodeProperties(firstFragment)[0]);
}

function isDescriptionTruncatedByComment(frontmatterBlock: string) {
	const fragments = rawDescriptionFragments(frontmatterBlock);
	if (fragments.length === 0 || isQuotedOrBlockScalar(fragments[0])) return false;
	return fragments.some((fragment) => INLINE_COMMENT_MARKER.test(fragment));
}

function skillFileOf(skillsDir: string, name: string) {
	return path.join(skillsDir, name, SKILL_FILE);
}

function hasTruncatedDescription(skillFile: string) {
	const frontmatter = fs.readFileSync(skillFile, 'utf8').match(FRONTMATTER_BLOCK);
	return frontmatter !== null && isDescriptionTruncatedByComment(frontmatter[1]);
}

export function findSkillDescriptionProblems(skillsDir: string) {
	if (!fs.existsSync(skillsDir)) return [];
	return fs
		.readdirSync(skillsDir, { withFileTypes: true })
		.filter((entry) => entry.isDirectory())
		.map((entry) => entry.name)
		.sort()
		.filter((name) => fs.existsSync(skillFileOf(skillsDir, name)) && hasTruncatedDescription(skillFileOf(skillsDir, name)))
		.map((name) => `${name}/${SKILL_FILE}: ${DESCRIPTION_TRUNCATED_BY_COMMENT_MESSAGE}`);
}
