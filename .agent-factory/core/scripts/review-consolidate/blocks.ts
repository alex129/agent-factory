import { CRITICAL, FINDINGS_BLOCK, type Finding, fail, isText, WARNING } from './model.ts';

const FENCE = '```';
const RESOLUTIONS_BLOCK = 'json resolutions';
const SEVERITIES = [CRITICAL, WARNING];
const FINDING_ID = /^F[1-9]\d*$/;
const LINE_BREAK = /\r?\n/;

type FieldRule = [(value: unknown) => boolean, string];

const isTextOrNull = (value: unknown) => value === null || isText(value);

const isFindingIdOrNull = (value: unknown) => value === null || (typeof value === 'string' && FINDING_ID.test(value));

const FIELD_RULES = new Map<string, FieldRule>([
	['severity', [(value) => SEVERITIES.includes(value as string), `must be ${SEVERITIES.join(' or ')}`]],
	['category', [isText, 'must be a non-empty string']],
	['file', [isText, 'must be a non-empty string']],
	['line', [(value) => Number.isInteger(value) && (value as number) > 0, 'must be a positive integer']],
	['claim', [isText, 'must be a non-empty string']],
	['evidence', [isText, 'must be a non-empty string']],
	['rule', [isTextOrNull, 'must be a non-empty string or null']],
	['repro', [isTextOrNull, 'must be a non-empty string or null']],
	['prior', [isFindingIdOrNull, 'must be a finding id F<n> or null']],
	['reopens', [isFindingIdOrNull, 'must be a finding id F<n> or null']],
]);

export function fencedBlocks(text: string, info: string): (string | null)[] {
	const blocks: (string | null)[] = [];
	let current: string[] | null = null;
	for (const line of text.split(LINE_BREAK)) {
		const trimmed = line.trim();
		if (current === null) {
			if (trimmed === `${FENCE}${info}`) current = [];
		} else if (trimmed === FENCE) {
			blocks.push(current.join('\n'));
			current = null;
		} else {
			current.push(line);
		}
	}
	return current === null ? blocks : [...blocks, null];
}

function parsedJson(block: string, info: string, source: string): unknown {
	try {
		return JSON.parse(block);
	} catch (error) {
		return fail(`${source}: \`${info}\` block is not valid JSON (${(error as Error).message})`);
	}
}

export function readArrayBlock(text: string, info: string, source: string): unknown[] {
	const blocks = fencedBlocks(text, info);
	const [block] = blocks;
	if (blocks.length !== 1 || block === null) fail(`${source}: needs exactly one closed \`${info}\` block, found ${blocks.length}`);
	const payload = parsedJson(block, info, source);
	if (!Array.isArray(payload)) fail(`${source}: \`${info}\` block must be a JSON array`);
	return payload;
}

function validateFinding(entry: unknown, where: string): Finding {
	if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) fail(`${where}: must be an object`);
	const fields = entry as Record<string, unknown>;
	for (const key of Object.keys(fields)) {
		if (!FIELD_RULES.has(key)) fail(`${where}: ${key}: unknown key`);
	}
	for (const [key, [isValid, message]] of FIELD_RULES) {
		if (!Object.hasOwn(fields, key)) fail(`${where}: ${key}: is missing (use null when it does not apply)`);
		if (!isValid(fields[key])) fail(`${where}: ${key}: ${message}`);
	}
	if (fields.prior !== null && fields.reopens !== null) fail(`${where}: reopens: must be null when prior is set`);
	return fields as Finding;
}

export function parseFindingsReport(text: string, display: string): Finding[] {
	if (fencedBlocks(text, RESOLUTIONS_BLOCK).length > 0) {
		fail(`${display}: a \`${RESOLUTIONS_BLOCK}\` block is not supported; re-emit each open prior finding with "prior"`);
	}
	return readArrayBlock(text, FINDINGS_BLOCK, display).map((entry, index) =>
		validateFinding(entry, `${display}: ${FINDINGS_BLOCK} entry ${index + 1}`),
	);
}
