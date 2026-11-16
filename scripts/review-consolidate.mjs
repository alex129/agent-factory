import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
	environmentsByTasksRank,
	HARNESS_ENVIRONMENT_ID,
	loadRepositoryEnvironmentBinding,
	loadRepositoryEnvironmentPaths,
} from './project-binding.mjs';
import { projectRoot } from './project-root.mjs';

export const PROGRESS_DIR = path.join('openspec', 'progress');
export const LENS_ORDER = ['correctness', 'security', 'tests', 'conventions'];
export const CRITICAL = 'CRITICAL';
export const WARNING = 'WARNING';
export const SEVERITY_ORDER = [CRITICAL, WARNING];
export const VERIFIABLE_CATEGORIES = ['correctness', 'error handling', 'async', 'security', 'domain design'];
export const RESOLVED = 'Resolved';
export const NOT_RESOLVED = 'Not resolved';
export const NO_LONGER_APPLICABLE = 'No longer applicable';
export const PRIOR_STATES = [RESOLVED, NOT_RESOLVED, NO_LONGER_APPLICABLE];
export const RESOLVED_STATES = [RESOLVED, NO_LONGER_APPLICABLE];
export const CONFIRMED = 'CONFIRMED';
export const REFUTED = 'REFUTED';
export const UNPROVEN = 'UNPROVEN';
export const UNVERIFIED = 'UNVERIFIED';
export const VERIFIER_VERDICTS = [CONFIRMED, REFUTED, UNPROVEN];
export const VERIFICATION_MARKS = [CONFIRMED, UNPROVEN, UNVERIFIED];
export const APPROVED = 'APPROVED';
export const CHANGES_REQUESTED = 'CHANGES_REQUESTED';
export const MAX_LINE_DISTANCE = 3;
export const MIN_CLAIM_SIMILARITY = 0.2;
export const FINDINGS_INFO_STRING = 'json findings';
export const RESOLUTIONS_INFO_STRING = 'json resolutions';
export const VERDICT_INFO_STRING = 'json verdict';
export const MERGE_COMMAND = 'merge';
export const FINALIZE_COMMAND = 'finalize';
export const CHECK_COMMAND = 'check';
export const REFUTED_HEADING = '### Refuted';
export const PREVIOUS_HEADING = '### Previous Report';
export const POLISH_HEADING = '### Polish Review';
export const POLISH_JUDGE_LENS = 'correctness';
export const IN_PROGRESS_STATUS = 'Status: in progress';
export const NO_PREVIOUS = 'None.';
export const LENS_FINDING_KEYS = ['severity', 'category', 'file', 'line', 'endLine', 'claim', 'evidence', 'repro', 'deferred'];

export function environmentsFromBinding(binding) {
	return [...environmentsByTasksRank(binding).map((environment) => environment.id), HARNESS_ENVIRONMENT_ID];
}

function knownEnvironments() {
	return environmentsFromBinding(loadRepositoryEnvironmentBinding());
}

const COMMANDS = [MERGE_COMMAND, FINALIZE_COMMAND];
const CHANGE_FLAG = '--change';
const PREVIOUS_FLAG = '--previous';
const UNVERIFIED_FLAG = '--unverified';
const POLISH_FLAG = '--polish';
const POLISH_MARK = '- yes';
const FLAG_PREFIX = '--';
const FENCE = '```';
const LIST_ITEM = '- ';
const FINDING_ID = /^F([1-9]\d*)$/;
const CHANGE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const REFUTED_ENTRY = /^- (F[1-9]\d*)(?=\s|$)/;
const HEADING_LINE = /^#/;
const LINE_BREAK = /\r?\n/;
const WORD = /[\p{L}\p{N}]+/gu;
const WHITESPACE = /\s+/g;
const TABLE_PIPE = /\|/g;
const REGEX_SPECIAL = /[.*+?^${}()|[\]\\]/g;
const EMPTY_CELL = '—';
const NO_ID = 0;
const JSON_INDENT = 2;
const METRICS_PREFIX = 'Metrics: ';
const USAGE =
	'usage: review-consolidate.mjs merge --change <c> [--previous <path> [--polish]] | finalize --change <c> [--previous <path> [--polish]] [--unverified <id>]… | check <report>';

export class ConsolidationError extends Error {}

function fail(message) {
	throw new ConsolidationError(message);
}

export function compareText(left, right) {
	if (left < right) return -1;
	if (left > right) return 1;
	return 0;
}

function compareNullableText(left, right) {
	if (left === right) return 0;
	if (left === null) return 1;
	if (right === null) return -1;
	return compareText(left, right);
}

function compareNullableNumber(left, right) {
	if (left === right) return 0;
	if (left === null) return 1;
	if (right === null) return -1;
	return left - right;
}

function rankIn(list, value) {
	const index = list.indexOf(value);
	return index === -1 ? list.length : index;
}

function environmentRank(env) {
	return env === null ? -1 : rankIn(knownEnvironments(), env);
}

function severityRank(severity) {
	return rankIn(SEVERITY_ORDER, severity);
}

function compareLensSource(left, right) {
	return rankIn(LENS_ORDER, left.lens) - rankIn(LENS_ORDER, right.lens) || environmentRank(left.env) - environmentRank(right.env);
}

export function idNumber(id) {
	const match = FINDING_ID.exec(id);
	return match === null ? null : Number(match[1]);
}

export function formatId(number) {
	return `F${number}`;
}

function compareIds(left, right) {
	return idNumber(left) - idNumber(right);
}

export function lensLabel(source) {
	return source.env === null ? source.lens : `${source.lens}_${source.env}`;
}

export function collapseWhitespace(text) {
	return text.replace(WHITESPACE, ' ').trim();
}

export function normaliseEvidence(evidence) {
	return collapseWhitespace(evidence.toLowerCase());
}

export function claimWords(claim) {
	return new Set(claim.toLowerCase().match(WORD) ?? []);
}

export function jaccardSimilarity(left, right) {
	const union = new Set([...left, ...right]);
	if (union.size === 0) return 0;
	const shared = [...left].filter((word) => right.has(word)).length;
	return shared / union.size;
}

function haveSameEvidence(left, right) {
	const evidence = normaliseEvidence(left.evidence);
	return evidence !== '' && evidence === normaliseEvidence(right.evidence);
}

function areNearInSameFile(left, right) {
	return (
		left.file !== null &&
		left.file === right.file &&
		left.line !== null &&
		right.line !== null &&
		Math.abs(left.line - right.line) <= MAX_LINE_DISTANCE
	);
}

export function shouldMerge(left, right) {
	if (left.deferred !== right.deferred) return false;
	if (haveSameEvidence(left, right)) return true;
	return areNearInSameFile(left, right) && jaccardSimilarity(claimWords(left.claim), claimWords(right.claim)) >= MIN_CLAIM_SIMILARITY;
}

export function groupFindings(findings) {
	const parent = findings.map((_, index) => index);
	const rootOf = (index) => {
		let root = index;
		while (parent[root] !== root) root = parent[root];
		return root;
	};
	for (let left = 0; left < findings.length; left += 1) {
		for (let right = left + 1; right < findings.length; right += 1) {
			if (!shouldMerge(findings[left], findings[right])) continue;
			const leftRoot = rootOf(left);
			const rightRoot = rootOf(right);
			parent[Math.max(leftRoot, rightRoot)] = Math.min(leftRoot, rightRoot);
		}
	}
	const groups = new Map();
	findings.forEach((_, index) => {
		const root = rootOf(index);
		groups.set(root, [...(groups.get(root) ?? []), findings[index]]);
	});
	return [...groups.keys()].sort((left, right) => left - right).map((root) => groups.get(root));
}

function compareOwnership(left, right) {
	return (
		severityRank(left.severity) - severityRank(right.severity) ||
		compareLensSource(left, right) ||
		compareText(left.report, right.report) ||
		left.index - right.index
	);
}

function uniqueSourceLabels(members) {
	const sources = [...members].sort(compareLensSource).map(lensLabel);
	return [...new Set(sources)];
}

function firstRepro(owner, members) {
	if (owner.repro !== null) return owner.repro;
	const withRepro = members.find((member) => member.repro !== null);
	return withRepro === undefined ? null : withRepro.repro;
}

export function toFindingRecord(fields) {
	return {
		id: fields.id,
		severity: fields.severity,
		category: fields.category,
		lens: fields.lens,
		env: fields.env,
		sources: fields.sources,
		file: fields.file,
		line: fields.line,
		endLine: fields.endLine,
		claim: fields.claim,
		evidence: fields.evidence,
		repro: fields.repro,
		deferred: fields.deferred,
		verification: fields.verification,
		verificationProof: fields.verificationProof,
		state: fields.state,
		resolutionEvidence: fields.resolutionEvidence,
	};
}

export function buildMergedFinding(members) {
	const ordered = [...members].sort(compareOwnership);
	const owner = ordered[0];
	return toFindingRecord({
		id: null,
		severity: owner.severity,
		category: owner.category,
		lens: owner.lens,
		env: owner.env,
		sources: uniqueSourceLabels(members),
		file: owner.file,
		line: owner.line,
		endLine: owner.endLine,
		claim: owner.claim,
		evidence: owner.evidence,
		repro: firstRepro(owner, ordered),
		deferred: owner.deferred,
		verification: null,
		verificationProof: null,
		state: null,
		resolutionEvidence: null,
	});
}

function compareForIdAssignment(left, right) {
	return (
		compareLensSource(left, right) ||
		compareNullableText(left.file, right.file) ||
		compareNullableNumber(left.line, right.line) ||
		compareNullableNumber(left.endLine, right.endLine) ||
		severityRank(left.severity) - severityRank(right.severity) ||
		compareText(left.category, right.category) ||
		compareText(left.claim, right.claim) ||
		compareText(left.evidence, right.evidence)
	);
}

export function mergeFindings(sourcedFindings, idBase) {
	return groupFindings(sourcedFindings)
		.map(buildMergedFinding)
		.sort(compareForIdAssignment)
		.map((finding, position) => toFindingRecord({ ...finding, id: formatId(idBase + position + 1) }));
}

export function isVerifiable(finding) {
	return finding.severity === CRITICAL && !finding.deferred && VERIFIABLE_CATEGORIES.includes(collapseWhitespace(finding.category.toLowerCase()));
}

export function idsNeedingVerification(findings) {
	return findings.filter(isVerifiable).map((finding) => finding.id);
}

export function isResolved(finding) {
	return RESOLVED_STATES.includes(finding.state);
}

export function blocksApproval(finding) {
	return finding.severity === CRITICAL && !finding.deferred && !isResolved(finding);
}

export function computeVerdict(findings) {
	return findings.some(blocksApproval) ? CHANGES_REQUESTED : APPROVED;
}

export function extractFencedBlocks(text, infoString) {
	const blocks = [];
	let current = null;
	for (const line of text.split(LINE_BREAK)) {
		const trimmed = line.trim();
		if (current === null) {
			if (trimmed === `${FENCE}${infoString}`) current = [];
			continue;
		}
		if (trimmed === FENCE) {
			blocks.push(current.join('\n'));
			current = null;
			continue;
		}
		current.push(line);
	}
	return { blocks, unterminated: current !== null };
}

export function readSingleJsonBlock(text, infoString, source) {
	const { blocks, unterminated } = extractFencedBlocks(text, infoString);
	if (unterminated) fail(`${source}: unterminated \`${infoString}\` block`);
	if (blocks.length === 0) fail(`${source}: no \`${infoString}\` block`);
	if (blocks.length > 1) fail(`${source}: more than one \`${infoString}\` block`);
	try {
		return JSON.parse(blocks[0]);
	} catch (error) {
		return fail(`${source}: \`${infoString}\` block is not valid JSON (${error.message})`);
	}
}

function isPlainObject(value) {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function requireObject(value, where) {
	if (!isPlainObject(value)) fail(`${where}: must be an object`);
	return value;
}

function requireOneOf(value, allowed, where) {
	if (!allowed.includes(value)) fail(`${where}: must be one of ${allowed.join(', ')}`);
	return value;
}

function requireText(value, where) {
	if (typeof value !== 'string' || value.trim() === '') fail(`${where}: must be a non-empty string`);
	return value.trim();
}

function requireString(value, where) {
	if (typeof value !== 'string') fail(`${where}: must be a string`);
	return value;
}

function optionalText(value, where) {
	if (value === undefined || value === null) return null;
	return requireText(value, where);
}

function optionalLine(value, where) {
	if (value === undefined || value === null) return null;
	if (!Number.isInteger(value) || value < 1) fail(`${where}: must be a positive integer or null`);
	return value;
}

function requireBoolean(value, where) {
	if (typeof value !== 'boolean') fail(`${where}: must be a boolean`);
	return value;
}

function requireId(value, where) {
	if (typeof value !== 'string' || idNumber(value) === null) fail(`${where}: must be a finding id F<n>`);
	return value;
}

function optionalOneOf(value, allowed, where) {
	if (value === null) return null;
	return requireOneOf(value, allowed, where);
}

function requireNullable(value, where) {
	if (value === undefined) fail(`${where}: is missing (use null)`);
	return value;
}

function requireEnvironment(value, where) {
	return optionalOneOf(requireNullable(value, where), knownEnvironments(), where);
}

function validateLocation(entry, where) {
	const file = optionalText(entry.file, `${where}: file`);
	const line = optionalLine(entry.line, `${where}: line`);
	const endLine = optionalLine(entry.endLine, `${where}: endLine`);
	if (line !== null && endLine !== null && endLine < line) fail(`${where}: endLine is before line`);
	return { file, line, endLine };
}

function ensureLensKeys(finding, where) {
	for (const key of LENS_FINDING_KEYS) {
		if (!Object.hasOwn(finding, key)) fail(`${where}: missing key "${key}"`);
	}
}

export function validateLensFinding(entry, where) {
	const finding = requireObject(entry, where);
	ensureLensKeys(finding, where);
	return {
		severity: requireOneOf(finding.severity, SEVERITY_ORDER, `${where}: severity`),
		category: collapseWhitespace(requireText(finding.category, `${where}: category`)),
		...validateLocation(finding, where),
		claim: requireText(finding.claim, `${where}: claim`),
		evidence: requireString(finding.evidence, `${where}: evidence`),
		repro: optionalText(finding.repro, `${where}: repro`),
		deferred: requireBoolean(finding.deferred, `${where}: deferred`),
	};
}

export function validateResolution(entry, where) {
	const resolution = requireObject(entry, where);
	return {
		id: requireId(resolution.id, `${where}: id`),
		state: requireOneOf(resolution.state, PRIOR_STATES, `${where}: state`),
		evidence: requireText(resolution.evidence, `${where}: evidence`),
	};
}

function validateSources(value, where) {
	if (!Array.isArray(value) || value.length === 0) fail(`${where}: must be a non-empty array`);
	return value.map((source, index) => requireText(source, `${where}[${index}]`));
}

export function validateRecordedFinding(entry, where) {
	const finding = requireObject(entry, where);
	return toFindingRecord({
		id: requireId(finding.id, `${where}: id`),
		severity: requireOneOf(finding.severity, SEVERITY_ORDER, `${where}: severity`),
		category: requireText(finding.category, `${where}: category`),
		lens: requireOneOf(finding.lens, LENS_ORDER, `${where}: lens`),
		env: requireEnvironment(finding.env, `${where}: env`),
		sources: validateSources(finding.sources, `${where}: sources`),
		...validateLocation(finding, where),
		claim: requireText(finding.claim, `${where}: claim`),
		evidence: requireString(finding.evidence, `${where}: evidence`),
		repro: optionalText(finding.repro, `${where}: repro`),
		deferred: requireBoolean(finding.deferred, `${where}: deferred`),
		verification: optionalOneOf(requireNullable(finding.verification, `${where}: verification`), VERIFICATION_MARKS, `${where}: verification`),
		verificationProof: optionalText(finding.verificationProof, `${where}: verificationProof`),
		state: optionalOneOf(requireNullable(finding.state, `${where}: state`), PRIOR_STATES, `${where}: state`),
		resolutionEvidence: optionalText(finding.resolutionEvidence, `${where}: resolutionEvidence`),
	});
}

function readJsonArrayBlock(text, infoString, source) {
	const payload = readSingleJsonBlock(text, infoString, source);
	if (!Array.isArray(payload)) fail(`${source}: \`${infoString}\` block must be a JSON array`);
	return payload;
}

function readOptionalJsonArrayBlock(text, infoString, source) {
	const { blocks, unterminated } = extractFencedBlocks(text, infoString);
	if (blocks.length === 0 && !unterminated) return null;
	return readJsonArrayBlock(text, infoString, source);
}

export function parseLensReport(text, source) {
	const findings = readJsonArrayBlock(text, FINDINGS_INFO_STRING, source);
	const resolutions = readOptionalJsonArrayBlock(text, RESOLUTIONS_INFO_STRING, source);
	return {
		findings: findings.map((entry, index) => validateLensFinding(entry, `${source}: ${FINDINGS_INFO_STRING} entry ${index + 1}`)),
		resolutions: (resolutions ?? []).map((entry, index) => validateResolution(entry, `${source}: ${RESOLUTIONS_INFO_STRING} entry ${index + 1}`)),
		hasResolutions: resolutions !== null,
	};
}

function validateMergedResolution(entry, where) {
	const resolution = requireObject(entry, where);
	return {
		...validateResolution(resolution, where),
		lens: requireOneOf(resolution.lens, LENS_ORDER, `${where}: lens`),
		env: requireEnvironment(resolution.env, `${where}: env`),
	};
}

export function parseMergedReport(text, source) {
	const findings = readJsonArrayBlock(text, FINDINGS_INFO_STRING, source);
	const resolutions = readJsonArrayBlock(text, RESOLUTIONS_INFO_STRING, source);
	return {
		findings: findings.map((entry, index) => validateRecordedFinding(entry, `${source}: finding ${index + 1}`)),
		resolutions: resolutions.map((entry, index) => validateMergedResolution(entry, `${source}: resolution ${index + 1}`)),
	};
}

export function parseRefutedEntries(text, source) {
	const lines = text.split(LINE_BREAK);
	const start = lines.findIndex((line) => line.trim() === REFUTED_HEADING);
	if (start === -1) fail(`${source}: no \`${REFUTED_HEADING}\` section`);
	const entries = [];
	for (const line of lines.slice(start + 1)) {
		if (HEADING_LINE.test(line)) break;
		const match = REFUTED_ENTRY.exec(line);
		if (match !== null) entries.push({ id: match[1], line: line.trimEnd() });
	}
	return entries;
}

function ensureUniqueIds(ids, source) {
	const seen = new Set();
	for (const id of ids) {
		if (seen.has(id)) fail(`${source}: finding id ${id} appears more than once`);
		seen.add(id);
	}
}

export function parsePreviousReport(text, source) {
	const payload = readJsonArrayBlock(text, FINDINGS_INFO_STRING, source);
	const findings = payload.map((entry, index) => validateRecordedFinding(entry, `${source}: finding ${index + 1}`));
	const refuted = parseRefutedEntries(text, source);
	ensureUniqueIds([...findings.map((finding) => finding.id), ...refuted.map((entry) => entry.id)], source);
	return { findings, refuted };
}

export function parseVerifierReport(text, source, expectedId) {
	const verdict = requireObject(readSingleJsonBlock(text, VERDICT_INFO_STRING, source), `${source}: ${VERDICT_INFO_STRING}`);
	const id = requireId(verdict.id, `${source}: id`);
	if (id !== expectedId) fail(`${source}: id ${id} does not match ${expectedId}`);
	return {
		id,
		verdict: requireOneOf(verdict.verdict, VERIFIER_VERDICTS, `${source}: verdict`),
		proof: requireText(verdict.proof, `${source}: proof`),
	};
}

export function highestId(previous) {
	const numbers = [...previous.findings.map((finding) => finding.id), ...previous.refuted.map((entry) => entry.id)].map(idNumber);
	return Math.max(NO_ID, ...numbers);
}

function compareResolutions(left, right) {
	return (
		compareIds(left.id, right.id) ||
		compareLensSource(left, right) ||
		compareText(left.state, right.state) ||
		compareText(left.evidence, right.evidence)
	);
}

export function collectResolutions(reports) {
	return reports
		.flatMap((report) => report.resolutions.map((resolution) => ({ ...resolution, lens: report.lens, env: report.env })))
		.sort(compareResolutions);
}

export function applyVerdicts(findings, verdicts) {
	const kept = [];
	const refuted = [];
	for (const finding of findings) {
		const outcome = verdicts.get(finding.id);
		if (outcome === undefined) {
			kept.push(finding);
		} else if (outcome.verdict === REFUTED) {
			refuted.push({ finding, proof: outcome.proof });
		} else {
			kept.push(withVerification(finding, outcome));
		}
	}
	return { kept, refuted };
}

function withVerification(finding, outcome) {
	const severity = outcome.verdict === UNPROVEN ? WARNING : finding.severity;
	return toFindingRecord({ ...finding, severity, verification: outcome.verdict, verificationProof: outcome.proof });
}

function ensureResolutionsNamePriorFindings(priorFindings, resolutions) {
	const priorIds = new Set(priorFindings.map((finding) => finding.id));
	for (const resolution of resolutions) {
		if (!priorIds.has(resolution.id)) {
			fail(`resolution row for ${resolution.id} from lens ${lensLabel(resolution)} names no prior finding`);
		}
	}
}

function judgeResolution(finding, resolutions, { change, previousSource, judgeOf = ownerJudgeOf }) {
	const judge = judgeOf(finding);
	const rows = resolutions.filter((resolution) => resolution.id === finding.id && isSameLens(resolution, judge));
	if (rows.length === 0) {
		const lensReport = path.join(PROGRESS_DIR, lensReportName(change, judge));
		fail(`${finding.id}: no resolution row from its ${judge.role} ${lensLabel(judge)} in ${lensReport} (prior report ${previousSource})`);
	}
	if (rows.length > 1) fail(`${finding.id}: more than one resolution row from its ${judge.role} ${lensLabel(judge)}`);
	return rows[0];
}

export function joinResolutions(priorFindings, resolutions, context) {
	ensureResolutionsNamePriorFindings(priorFindings, resolutions);
	return priorFindings.map((finding) => {
		if (finding.deferred || isResolved(finding)) return finding;
		const resolution = judgeResolution(finding, resolutions, context);
		return toFindingRecord({ ...finding, state: resolution.state, resolutionEvidence: resolution.evidence });
	});
}

function tableCell(value) {
	if (value === null || value === '') return EMPTY_CELL;
	return collapseWhitespace(String(value)).replace(TABLE_PIPE, '\\|');
}

function lineRange(finding) {
	if (finding.line === null) return null;
	if (finding.endLine === null || finding.endLine === finding.line) return String(finding.line);
	return `${finding.line}-${finding.endLine}`;
}

function location(finding) {
	if (finding.file === null) return 'no file:line';
	const range = lineRange(finding);
	return range === null ? finding.file : `${finding.file}:${range}`;
}

function renderTable(headers, rows) {
	return [`| ${headers.join(' | ')} |`, `|${headers.map(() => '---').join('|')}|`, ...rows.map((row) => `| ${row.map(tableCell).join(' | ')} |`)];
}

function renderJsonBlock(infoString, payload) {
	return [`${FENCE}${infoString}`, JSON.stringify(payload, null, JSON_INDENT), FENCE];
}

function renderIdList(ids) {
	return ids.length === 0 ? ['None.'] : ids.map((id) => `- ${id}`);
}

function renderOrEmpty(rows, render, emptyLine) {
	return rows.length === 0 ? [emptyLine] : render(rows);
}

export function parsePreviousReference(text, source) {
	const lines = text.split(LINE_BREAK);
	const start = lines.findIndex((line) => line.trim() === PREVIOUS_HEADING);
	if (start === -1) fail(`${source}: no \`${PREVIOUS_HEADING}\` section`);
	const reference = lines.slice(start + 1).find((line) => line.trim() !== '');
	const value = reference === undefined ? '' : reference.trim();
	if (value === NO_PREVIOUS) return null;
	if (!value.startsWith(LIST_ITEM)) fail(`${source}: \`${PREVIOUS_HEADING}\` must hold "${NO_PREVIOUS}" or "${LIST_ITEM}<path>"`);
	return value.slice(LIST_ITEM.length);
}

function ensureSamePolish(mergedPolish, polish, mergedSource) {
	if (mergedPolish === polish) return;
	fail(
		`${mergedSource}: merge ran ${mergedPolish ? 'with' : 'without'} ${POLISH_FLAG} but finalize ${polish ? 'got' : 'did not get'} ${POLISH_FLAG}; pass ${POLISH_FLAG} to both or to neither`,
	);
}

function ensureSamePrevious(mergedPrevious, previous, mergedSource) {
	if (mergedPrevious === previous) return;
	fail(
		`${mergedSource}: merge ran with --previous ${mergedPrevious ?? '(none)'} but finalize got --previous ${previous ?? '(none)'}; pass the same snapshot to both`,
	);
}

export function renderMergedReport({ change, previous, reportPaths, findings, resolutions, polish = false }) {
	const rows = findings.map((finding) => [
		finding.id,
		finding.severity,
		finding.category,
		lensLabel(finding),
		finding.sources.join(', '),
		finding.file,
		lineRange(finding),
		finding.claim,
		finding.deferred ? 'yes' : 'no',
	]);
	const headers = ['Id', 'Severity', 'Category', 'Owner', 'Sources', 'File', 'Line(s)', 'Claim', 'Deferred'];
	return [
		`## Merged Findings: ${change}`,
		'',
		PREVIOUS_HEADING,
		previous === null ? NO_PREVIOUS : `${LIST_ITEM}${previous}`,
		'',
		...(polish ? [POLISH_HEADING, POLISH_MARK, ''] : []),
		'### Lens Reports',
		...reportPaths.map((reportPath) => `- ${reportPath}`),
		'',
		'### Findings',
		...renderOrEmpty(rows, (present) => renderTable(headers, present), 'No findings.'),
		'',
		...renderJsonBlock(FINDINGS_INFO_STRING, findings),
		'',
		...renderJsonBlock(RESOLUTIONS_INFO_STRING, resolutions),
		'',
		'### Needs Verification',
		...renderIdList(idsNeedingVerification(findings)),
		'',
	].join('\n');
}

function renderNewFindings(findings) {
	const headers = ['Id', 'Severity', 'Category', 'Owner', 'Sources', 'File', 'Line(s)', 'Claim', 'Repro test', 'Verification'];
	const rows = findings.map((finding) => [
		finding.id,
		finding.severity,
		finding.category,
		lensLabel(finding),
		finding.sources.join(', '),
		finding.file,
		lineRange(finding),
		finding.claim,
		finding.repro,
		finding.verification,
	]);
	return renderOrEmpty(rows, (present) => renderTable(headers, present), 'No findings.');
}

function renderPriorFindings(findings) {
	const headers = ['Id', 'Severity', 'Category', 'Owner', 'File', 'Line(s)', 'Claim', 'State', 'Evidence'];
	const rows = findings.map((finding) => [
		finding.id,
		finding.severity,
		finding.category,
		lensLabel(finding),
		finding.file,
		lineRange(finding),
		finding.claim,
		finding.state,
		finding.resolutionEvidence,
	]);
	return renderOrEmpty(rows, (present) => renderTable(headers, present), 'No prior findings.');
}

function renderDeferredNotes(findings) {
	const lines = findings.map(
		(finding) => `- ${finding.id} — \`${location(finding)}\` — ${collapseWhitespace(finding.claim)} (owner ${lensLabel(finding)})`,
	);
	return lines.length === 0 ? ['None.'] : lines;
}

export function renderRefutedLine({ finding, proof }) {
	return `- ${finding.id} — ${finding.severity} ${finding.category} \`${location(finding)}\` (owner ${lensLabel(finding)}) — ${collapseWhitespace(finding.claim)} — proof: ${collapseWhitespace(proof)}`;
}

function countWhere(findings, predicate) {
	return findings.filter(predicate).length;
}

export function renderConsolidatedReport({ change, hasPrevious, priorFindings, newFindings, refutedEntries, verdict }) {
	const activeNew = newFindings.filter((finding) => !finding.deferred);
	const deferredNew = newFindings.filter((finding) => finding.deferred);
	const activePrior = priorFindings.filter((finding) => !finding.deferred);
	const allFindings = [...priorFindings, ...newFindings].sort((left, right) => compareIds(left.id, right.id));
	return [
		`## Consolidated Review: ${change}`,
		'',
		'### Findings',
		...renderNewFindings(activeNew),
		'',
		...(hasPrevious ? ['### Prior Findings Resolution', ...renderPriorFindings(activePrior), ''] : []),
		'### Deferred Notes (non-blocking, excluded from the verdict)',
		...renderDeferredNotes(deferredNew),
		'',
		...renderJsonBlock(FINDINGS_INFO_STRING, allFindings),
		'',
		REFUTED_HEADING,
		...(refutedEntries.length === 0 ? ['None.'] : refutedEntries.map((entry) => entry.line)),
		'',
		`### Verdict: ${verdict}`,
		'',
		`**Unresolved prior CRITICALs**: ${countWhere(activePrior, blocksApproval)}`,
		`**New CRITICALs**: ${countWhere(activeNew, blocksApproval)}`,
		`**Deferred notes**: ${deferredNew.length}`,
		'',
	].join('\n');
}

export function lensReportPattern(change) {
	const escaped = change.replace(REGEX_SPECIAL, '\\$&');
	return new RegExp(`^review_${escaped}_(${LENS_ORDER.join('|')})(?:_(${knownEnvironments().join('|')}))?\\.md$`);
}

export function lensReportName(change, source) {
	return `review_${change}_${lensLabel(source)}.md`;
}

export function mergedReportName(change) {
	return `review_${change}_merged.md`;
}

export function consolidatedReportName(change) {
	return `review_${change}.md`;
}

export function verifierReportName(change, id) {
	return `review_${change}_verify_${id}.md`;
}

function progressPaths(cwd, name) {
	return { absolute: path.join(cwd, PROGRESS_DIR, name), display: path.join(PROGRESS_DIR, name) };
}

function readTextFile(absolutePath, display) {
	if (!fs.existsSync(absolutePath)) fail(`${display}: file not found`);
	return fs.readFileSync(absolutePath, 'utf8');
}

function listProgressDir(cwd) {
	const directory = path.join(cwd, PROGRESS_DIR);
	if (!fs.existsSync(directory)) fail(`${PROGRESS_DIR}: directory not found`);
	return fs.readdirSync(directory).sort(compareText);
}

export function readLensReports(cwd, change) {
	const pattern = lensReportPattern(change);
	const names = listProgressDir(cwd).filter((name) => pattern.test(name));
	if (names.length === 0) fail(`${PROGRESS_DIR}: no lens report review_${change}_<lens>[_<env>].md found`);
	return names.map((name) => {
		const [, lens, env] = pattern.exec(name);
		const { absolute, display } = progressPaths(cwd, name);
		const report = parseLensReport(readTextFile(absolute, display), display);
		const source = { lens, env: env === undefined ? null : env, report: name };
		return {
			...source,
			display,
			findings: report.findings.map((finding, index) => ({ ...finding, ...source, index })),
			resolutions: report.resolutions,
			hasResolutions: report.hasResolutions,
		};
	});
}

function isSameLens(source, lens) {
	return source.lens === lens.lens && source.env === lens.env;
}

function ownerJudgeOf(finding) {
	return { lens: finding.lens, env: finding.env, role: 'owner lens', relation: 'owns' };
}

function environmentHoldingFile(file) {
	if (file === null) return null;
	const environment = loadRepositoryEnvironmentPaths().find(({ paths }) => paths.some((prefix) => file.startsWith(prefix)));
	return environment === undefined ? null : environment.id;
}

function polishJudgeOf(finding) {
	const env = finding.env ?? environmentHoldingFile(finding.file);
	if (env === null) {
		fail(
			`${finding.id}: no environment holds ${finding.file ?? 'a finding with no file'}; run this round's merge and finalize without ${POLISH_FLAG} (full delta panel)`,
		);
	}
	return { lens: POLISH_JUDGE_LENS, env, role: 'polish judge', relation: 'judges' };
}

export function priorFindingJudge(polish) {
	return polish ? polishJudgeOf : ownerJudgeOf;
}

function isOpenPriorFinding(finding) {
	return !finding.deferred && !isResolved(finding);
}

export function judgeReportsOfOpenPriorFindings(change, priorFindings, reports, judgeOf = ownerJudgeOf) {
	return priorFindings.filter(isOpenPriorFinding).map((finding) => {
		const judge = judgeOf(finding);
		const report = reports.find((candidate) => isSameLens(candidate, judge));
		if (report === undefined) {
			const expected = path.join(PROGRESS_DIR, lensReportName(change, judge));
			fail(
				`${expected}: not found; it is the ${judge.role} report of prior finding ${finding.id} and must judge it in a \`${RESOLUTIONS_INFO_STRING}\` row`,
			);
		}
		if (!report.hasResolutions) {
			fail(
				`${report.display}: no \`${RESOLUTIONS_INFO_STRING}\` block; this lens ${judge.relation} prior finding ${finding.id} and must judge it in a resolution row`,
			);
		}
		return { finding, report };
	});
}

function ensurePolishJudgeRows(judgedPriorFindings) {
	for (const { finding, report } of judgedPriorFindings) {
		if (!report.resolutions.some((resolution) => resolution.id === finding.id)) {
			fail(`${report.display}: no resolution row for prior finding ${finding.id}; under ${POLISH_FLAG} this lens judges it`);
		}
	}
}

export function readPreviousReport(cwd, change, previousPath) {
	if (path.basename(previousPath) === consolidatedReportName(change)) {
		fail(`${previousPath}: --previous must name the previous round's snapshot review_${change}_round<N>.md, not the current consolidated report`);
	}
	return parsePreviousReport(readTextFile(path.resolve(cwd, previousPath), previousPath), previousPath);
}

function writeProgressFile(cwd, name, content) {
	const { absolute, display } = progressPaths(cwd, name);
	fs.writeFileSync(absolute, content);
	return display;
}

export function runMerge({ cwd, change, previous, polish = false }) {
	const reports = readLensReports(cwd, change);
	const prior = previous === null ? null : readPreviousReport(cwd, change, previous);
	if (prior !== null) {
		const judgedPriorFindings = judgeReportsOfOpenPriorFindings(change, prior.findings, reports, priorFindingJudge(polish));
		if (polish) ensurePolishJudgeRows(judgedPriorFindings);
	}
	const idBase = prior === null ? NO_ID : highestId(prior);
	const findings = mergeFindings(
		reports.flatMap((report) => report.findings),
		idBase,
	);
	const content = renderMergedReport({
		change,
		previous,
		reportPaths: reports.map((report) => report.display),
		findings,
		resolutions: collectResolutions(reports),
		polish,
	});
	const outputPath = writeProgressFile(cwd, mergedReportName(change), content);
	return { outputPath, needsVerification: idsNeedingVerification(findings) };
}

function ensureNewIdsAbovePrevious(findings, prior, previousPath) {
	const base = highestId(prior);
	const reused = findings.find((finding) => idNumber(finding.id) <= base);
	if (reused !== undefined) {
		fail(`${reused.id}: merged id reuses an id of ${previousPath}; re-run merge with --previous ${previousPath}`);
	}
}

function ensureUnverifiedIdsNeedVerification(unverified, needed) {
	for (const id of unverified) {
		if (!needed.includes(id)) fail(`${id}: --unverified names an id that needs no verification`);
	}
}

function unverifiedOutcome(id) {
	return { id, verdict: UNVERIFIED, proof: null };
}

function isUnfinishedReport(text) {
	const [firstLine = ''] = text.split(LINE_BREAK);
	return firstLine.trim() === IN_PROGRESS_STATUS;
}

function readFinishedVerifierReport(text, display, id) {
	if (isUnfinishedReport(text)) {
		fail(`${display}: verifier report is still \`${IN_PROGRESS_STATUS}\` (relaunch its verifier, or pass --unverified ${id} if it failed twice)`);
	}
	return parseVerifierReport(text, display, id);
}

function readUnverifiedVerifierReport(text, display, id) {
	try {
		return readFinishedVerifierReport(text, display, id);
	} catch (error) {
		if (error instanceof ConsolidationError) return unverifiedOutcome(id);
		throw error;
	}
}

function readVerdict(cwd, change, id, isUnverified) {
	const { absolute, display } = progressPaths(cwd, verifierReportName(change, id));
	if (!fs.existsSync(absolute)) {
		if (isUnverified) return unverifiedOutcome(id);
		return fail(`${id}: verifier report ${display} not found (pass --unverified ${id} if its verifier failed twice)`);
	}
	const text = fs.readFileSync(absolute, 'utf8');
	return isUnverified ? readUnverifiedVerifierReport(text, display, id) : readFinishedVerifierReport(text, display, id);
}

export function readVerdicts(cwd, change, neededIds, unverified) {
	return new Map(neededIds.map((id) => [id, readVerdict(cwd, change, id, unverified.includes(id))]));
}

export function runFinalize({ cwd, change, previous, unverified, polish = false }) {
	const merged = readMergedReport(cwd, change);
	ensureSamePrevious(merged.previous, previous, merged.source);
	ensureSamePolish(merged.polish, polish, merged.source);
	const prior = previous === null ? null : readPreviousReport(cwd, change, previous);
	if (prior !== null) ensureNewIdsAbovePrevious(merged.findings, prior, previous);
	const neededIds = idsNeedingVerification(merged.findings);
	ensureUnverifiedIdsNeedVerification(unverified, neededIds);
	const { kept, refuted } = applyVerdicts(merged.findings, readVerdicts(cwd, change, neededIds, unverified));
	const priorFindings =
		prior === null
			? []
			: joinResolutions(prior.findings, merged.resolutions, { change, previousSource: previous, judgeOf: priorFindingJudge(polish) });
	const refutedEntries = [
		...(prior === null ? [] : prior.refuted),
		...refuted.map((entry) => ({ id: entry.finding.id, line: renderRefutedLine(entry) })),
	].sort((left, right) => compareIds(left.id, right.id));
	const verdict = computeVerdict([...priorFindings, ...kept]);
	const content = renderConsolidatedReport({
		change,
		hasPrevious: prior !== null,
		priorFindings,
		newFindings: kept,
		refutedEntries,
		verdict,
	});
	return {
		outputPath: writeProgressFile(cwd, consolidatedReportName(change), content),
		verdict,
		metrics: formatMetricsLine(
			kept.filter((finding) => !finding.deferred),
			refuted.length,
		),
	};
}

function severityCountsByLens(findings) {
	const counts = new Map();
	for (const finding of findings) {
		const label = lensLabel(finding);
		const current = counts.get(label) ?? { critical: 0, warning: 0 };
		counts.set(label, {
			critical: current.critical + (finding.severity === CRITICAL ? 1 : 0),
			warning: current.warning + (finding.severity === WARNING ? 1 : 0),
		});
	}
	return [...counts].sort(([left], [right]) => compareText(left, right));
}

function formatMetricsLine(findings, refutedCount) {
	const lensTokens = severityCountsByLens(findings).map(([label, { critical, warning }]) => `${label}=critical:${critical},warning:${warning}`);
	return [`${METRICS_PREFIX}refuted=${refutedCount}`, ...lensTokens].join(' ');
}

function readMergedReport(cwd, change) {
	const { absolute, display } = progressPaths(cwd, mergedReportName(change));
	const text = readTextFile(absolute, display);
	return {
		...parseMergedReport(text, display),
		previous: parsePreviousReference(text, display),
		polish: text.split(LINE_BREAK).some((line) => line.trim() === POLISH_HEADING),
		source: display,
	};
}

function takeValue(args, index, flag) {
	const value = args[index + 1];
	if (value === undefined || value.startsWith(FLAG_PREFIX)) fail(`${flag} needs a value`);
	return value;
}

function assignOnce(current, flag, value) {
	if (current !== null) fail(`${flag} given more than once`);
	return value;
}

export function parseArguments(argv) {
	const [command, ...args] = argv;
	if (!COMMANDS.includes(command)) fail(USAGE);
	let change = null;
	let previous = null;
	let polish = false;
	const unverified = [];
	let index = 0;
	while (index < args.length) {
		const flag = args[index];
		if (flag === POLISH_FLAG) {
			if (polish) fail(`${POLISH_FLAG} given more than once`);
			polish = true;
			index += 1;
			continue;
		}
		const value = takeValue(args, index, flag);
		if (flag === CHANGE_FLAG) change = assignOnce(change, flag, value);
		else if (flag === PREVIOUS_FLAG) previous = assignOnce(previous, flag, value);
		else if (flag === UNVERIFIED_FLAG && command === FINALIZE_COMMAND) unverified.push(requireId(value, flag));
		else fail(`unknown argument ${flag}; ${USAGE}`);
		index += 2;
	}
	if (change === null || !CHANGE_NAME.test(change)) fail(`${CHANGE_FLAG} <change> is required and must match ${CHANGE_NAME}`);
	if (polish && previous === null)
		fail(`${POLISH_FLAG} requires ${PREVIOUS_FLAG} <snapshot>: a polish review judges the prior findings of the polish list`);
	return { command, change, previous, polish, unverified: [...new Set(unverified)].sort(compareIds) };
}

function parseCheckArguments(args) {
	if (args.length !== 1 || args[0].startsWith(FLAG_PREFIX)) fail(USAGE);
	return { report: args[0] };
}

function runCheck({ cwd, report }) {
	parseLensReport(readTextFile(path.resolve(cwd, report), report), report);
	return `ok ${report}\n`;
}

export function main(argv, cwd) {
	const [command, ...args] = argv;
	if (command === CHECK_COMMAND) return runCheck({ cwd, ...parseCheckArguments(args) });
	const options = parseArguments(argv);
	if (options.command === MERGE_COMMAND) {
		const { outputPath, needsVerification } = runMerge({ cwd, ...options });
		const needed = needsVerification.length === 0 ? 'none' : needsVerification.join(' ');
		return `${outputPath}\nNeeds verification: ${needed}\n`;
	}
	const { outputPath, verdict, metrics } = runFinalize({ cwd, ...options });
	return `${outputPath}\nVerdict: ${verdict}\n${metrics}\n`;
}

function isEntryPoint() {
	const invoked = process.argv[1];
	return invoked !== undefined && pathToFileURL(path.resolve(invoked)).href === import.meta.url;
}

if (isEntryPoint()) {
	try {
		const argv = process.argv.slice(2);
		process.stdout.write(main(argv, argv[0] === CHECK_COMMAND ? process.cwd() : projectRoot()));
	} catch (error) {
		process.stderr.write(`review-consolidate: ${error.message}\n`);
		process.exitCode = 1;
	}
}
