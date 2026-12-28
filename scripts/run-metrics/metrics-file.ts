import { MILESTONE_START, PHASES, parseMilestoneLine } from './events.ts';
import type { Round, RunOutcome } from './types.ts';

const IDENTITY_KEYS = ['issue', 'change', 'lane', 'size', 'context', 'harnessVersion'] as const;
const ENVIRONMENTS_KEY = 'environments';
const COUNT_KEYS = ['fixRounds', 'verificationFailures'];
const DERIVED_COUNT_KEYS = ['reviewRounds', 'decisions', 'doubts', 'followUps', 'openDoubts', 'openFollowUps'];
const ENTRY_LINE = /^(decision|followup|doubt) ([dfq]\d+)$/;
const CLOSE_LINE = /^close ([dfq]\d+) \S+$/;
const VERDICT_KEY = 'verdict';
const END_REASON_KEY = 'end';
const KEY_VALUE_LINE = /^(\S+) (.+)$/;
const INTEGER_TEXT = /^\d+$/;
const ENVIRONMENT_SEPARATOR = /[\s,]+/;
const ROUND_EDGE_LINE = /^round (\d+) (\S+) (start|end) (\S+)$/;
const ROUND_FINDINGS_LINE = /^round (\d+) findings critical=(\d+) warning=(\d+) confirmed=(\d+) refuted=(\d+)$/;
const ROUND_LENS_LINE = /^round (\d+) lens (\S+) critical=(\d+) warning=(\d+)$/;

type Metrics = Omit<RunOutcome, never> & { rounds: Map<number, Round> };

type IdentityKey = (typeof IDENTITY_KEYS)[number];

const METRICS_LINE_READERS = [readMilestoneLine, readRoundLine, readKeyValueLine];

function emptyMetrics(): Metrics {
	return {
		...(Object.fromEntries(IDENTITY_KEYS.map((key) => [key, null])) as Record<IdentityKey, null>),
		environments: null,
		verdict: null,
		endReason: null,
		phases: Object.fromEntries(PHASES.map((phase) => [phase, { start: null, end: null }])),
		counts: Object.fromEntries([...COUNT_KEYS, ...DERIVED_COUNT_KEYS].map((key) => [key, 0])),
		rounds: new Map(),
	};
}

function readMilestoneLine(metrics: Metrics, line: string) {
	const milestone = parseMilestoneLine(line);
	if (milestone === null) return false;
	const { phase, edge, at } = milestone;
	const span = metrics.phases[phase];
	if (span === undefined) return false;
	if (edge !== MILESTONE_START) span.end = at;
	else if (span.start === null) span.start = at;
	return true;
}

function roundEntry(metrics: Metrics, number: string) {
	const n = Number(number);
	const known = metrics.rounds.get(n);
	if (known !== undefined) return known;
	const round: Round = { n, kind: null, start: null, end: null, critical: 0, warning: 0, confirmedCritical: 0, refuted: 0, byLens: {} };
	metrics.rounds.set(n, round);
	return round;
}

function readFindingsLine(metrics: Metrics, line: string) {
	const findings = ROUND_FINDINGS_LINE.exec(line);
	if (findings === null) return false;
	const [, number, critical, warning, confirmed, refuted] = findings as unknown as string[];
	Object.assign(roundEntry(metrics, number as string), {
		critical: Number(critical),
		warning: Number(warning),
		confirmedCritical: Number(confirmed),
		refuted: Number(refuted),
	});
	return true;
}

function readLensLine(metrics: Metrics, line: string) {
	const lens = ROUND_LENS_LINE.exec(line);
	if (lens === null) return false;
	const [, number, name, critical, warning] = lens as unknown as string[];
	roundEntry(metrics, number as string).byLens[name as string] = { critical: Number(critical), warning: Number(warning) };
	return true;
}

function readEdgeLine(metrics: Metrics, line: string) {
	const edge = ROUND_EDGE_LINE.exec(line);
	if (edge === null) return false;
	const [, number, kind, side, at] = edge as unknown as string[];
	const round = roundEntry(metrics, number as string);
	round.kind = kind as string;
	if (side !== MILESTONE_START) round.end = at as string;
	else if (round.start === null) round.start = at as string;
	return true;
}

function readRoundLine(metrics: Metrics, line: string) {
	return readFindingsLine(metrics, line) || readLensLine(metrics, line) || readEdgeLine(metrics, line);
}

function isIdentityKey(key: string): key is IdentityKey {
	return (IDENTITY_KEYS as readonly string[]).includes(key);
}

function environmentsOf(value: string) {
	return value.split(ENVIRONMENT_SEPARATOR).filter((environment) => environment !== '');
}

function readKeyValueLine(metrics: Metrics, line: string) {
	const match = KEY_VALUE_LINE.exec(line);
	if (match === null) return false;
	const [, key, value] = match as unknown as [string, string, string];
	if (COUNT_KEYS.includes(key) && INTEGER_TEXT.test(value)) metrics.counts[key] = Number(value);
	else if (key === VERDICT_KEY) metrics.verdict = value;
	else if (key === END_REASON_KEY) metrics.endReason = value;
	else if (key === ENVIRONMENTS_KEY) metrics.environments = environmentsOf(value);
	else if (isIdentityKey(key)) metrics[key] = value;
	return true;
}

export function registeredEntries(text: string | null | undefined) {
	const lines = (text ?? '').split('\n').map((line) => line.trim());
	const closed = new Set(lines.map((line) => CLOSE_LINE.exec(line)?.[1]).filter(Boolean));
	return lines
		.map((line) => ENTRY_LINE.exec(line))
		.filter((match) => match !== null)
		.map((match) => {
			const [, kind, id] = match as unknown as [string, string, string];
			return { kind, id, closed: closed.has(id) };
		});
}

export function parseMetricsFile(text: string | null | undefined) {
	const metrics = emptyMetrics();
	const lines = (text ?? '').split('\n').map((line) => line.trim());
	for (const line of lines) METRICS_LINE_READERS.some((read) => read(metrics, line));
	const entries = registeredEntries(text);
	const rounds = [...metrics.rounds.values()];
	metrics.counts.reviewRounds = rounds.filter((round) => round.end !== null).length;
	metrics.counts.decisions = entries.filter(({ kind }) => kind === 'decision').length;
	const doubts = entries.filter(({ kind }) => kind === 'doubt');
	const followUps = entries.filter(({ kind }) => kind === 'followup');
	metrics.counts.doubts = doubts.length;
	metrics.counts.followUps = followUps.length;
	metrics.counts.openDoubts = doubts.filter(({ closed }) => !closed).length;
	metrics.counts.openFollowUps = followUps.filter(({ closed }) => !closed).length;
	return { ...metrics, rounds: rounds.sort((left, right) => left.n - right.n) };
}
