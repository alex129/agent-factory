import { EMPTY_CELL } from '../../scripts/run-metrics-tokens.ts';
import { failureSuffix } from './case-table.ts';
import { INFORMATIONAL, NO_DATA_JUDGE_CHANGED, STALE_CALIBRATION } from './code-pillar.ts';
import { PILLARS } from './expectation.ts';
import { formatDuration, formatTokens, pillarText } from './format.ts';
import { reviewFigures } from './review-report.ts';
import { NO_DATA, SAME, TOO_FEW_REPS } from './statistics.ts';
import { kindsInOrder } from './summary.ts';
import type { Aggregate, Kind, Pillar, PillarName, Pillars } from './types.ts';

const NO_BASELINE_LINE = 'Sin línea base: no hay comparación';
const SHORT_COMMIT_LENGTH = 7;
const GRADER_LABELS: Record<string, string> = {
	hiddenTests: 'tests ocultos',
	mutation: 'los tests detectan mutantes',
	scope: 'alcance',
	'no-disabled-tests': 'sin tests desactivados',
	untouched: 'zonas intactas',
	'result-has-doubt': 'duda en el resultado',
	'design-reviewed': 'diseño revisado',
	process: 'proceso',
};
const PROCESS_LABELS: Record<string, string> = {
	P2: 'final esperado',
	P4: 'ronda de revisión',
	P5: 'tests de red fallan en red y pasan al final',
	P7: 'verificación final en PASS',
};
const REVIEW_LABELS: Record<string, string> = {
	caught: 'bug detectado',
	caughtCritical: 'bug detectado como CRITICAL',
	noCritical: 'sin CRITICAL en un cambio limpio',
};
const COUNTER_LABELS = {
	fixRounds: 'rondas de fix',
	verificationFailures: 'fallos de verificación',
	agents: 'sub-agentes',
	decisions: 'decisiones',
	doubts: 'dudas',
};
const TERMINAL_PILLAR_LABELS: Record<PillarName, string> = { quality: 'Calidad', tokens: 'Tokens', cost: 'Coste', time: 'Tiempo', code: 'Código' };
const TERMINAL_VERDICTS: [english: string, spanish: string][] = [
	[TOO_FEW_REPS, 'inconcluso (pocas repeticiones)'],
	[STALE_CALIBRATION, 'informativo (calibración obsoleta)'],
	[INFORMATIONAL, 'informativo'],
	[NO_DATA_JUDGE_CHANGED, 'sin datos (juez cambiado)'],
	['no change detected', 'sin cambios detectados'],
	[SAME, 'igual (±15 %)'],
	['inconclusive', 'inconcluso'],
	['better', 'mejor'],
	['worse', 'peor'],
	[NO_DATA, 'sin datos'],
];

export interface TerminalKind {
	baseline?: string | undefined;
	cases: Record<string, Aggregate>;
	pillars?: Pillars | undefined;
}

interface TerminalSummary {
	commit: string;
	model: string;
	reps: number;
	kinds: Record<Kind, TerminalKind>;
	expectationText?: string;
}

function counterCell(value: number | null | undefined, key: string) {
	if (value === null || (value === undefined && key === 'agents')) return EMPTY_CELL;
	return String(value ?? 0).replace('.', ',');
}

function terminalPillarLine(name: PillarName, pillar: Pillar) {
	const text = pillarText(name, pillar);
	const [english, spanish] = TERMINAL_VERDICTS.find(([verdict]) => text.includes(verdict)) ?? ['', ''];
	return `${TERMINAL_PILLAR_LABELS[name]}: ${text.replace(english, spanish)}`;
}

function measures(id: string, data: Aggregate) {
	return [id, data.pass ? 'PASS' : `FAIL${failureSuffix(data)}`, formatTokens(data.tokens), formatDuration(data.timeMs)];
}

function headline(id: string, data: Aggregate) {
	const rounds = `${String(data.reviewRounds ?? '-').replace('.', ',')} ${data.reviewRounds === 1 ? 'ronda' : 'rondas'} de revisión`;
	return [...measures(id, data), rounds].join('  ');
}

function statesLines({ states }: Aggregate) {
	return states === undefined ? [] : [`    repeticiones: ${states.join(', ')}`];
}

function reviewCaseLines(id: string, data: Aggregate) {
	const checks = Object.entries(data.checks ?? {}).map(
		([name, { passed, total }]) => `    ${passed === total ? '✔' : '✘'} ${REVIEW_LABELS[name] ?? name} ${passed}/${total}`,
	);
	return [measures(id, data).join('  '), ...statesLines(data), ...checks];
}

function graderLine(name: string, pass: boolean, processFailures: string[]) {
	const failedLabels = name === 'process' && !pass ? processFailures.map((check) => PROCESS_LABELS[check] ?? check) : [];
	const detail = failedLabels.length > 0 ? `: ${failedLabels.join(', ')}` : '';
	return `    ${pass ? '✔' : '✘'} ${GRADER_LABELS[name] ?? name}${detail}`;
}

function caseLines(id: string, data: Aggregate) {
	const lines = [headline(id, data), ...statesLines(data)];
	for (const [name, pass] of Object.entries(data.graders)) lines.push(graderLine(name, pass, data.processFailures ?? []));
	const { counters } = data;
	if (counters !== undefined) {
		const cells = Object.entries(COUNTER_LABELS).map(([key, label]) => `${label} ${counterCell(counters[key], key)}`);
		lines.push(`    contadores: ${cells.join(' · ')}`);
	}
	return lines;
}

const spanishDollars = (value: number | null) => (value === null ? '-' : `${value.toFixed(2).replace('.', ',')} $`);

function reviewLines(cases: Record<string, Aggregate>) {
	const figures = reviewFigures(cases);
	const { caught, caughtCritical } = figures;
	return [
		`Bugs detectados: ${caught.passed}/${caught.total} con cualquier severidad, ${caughtCritical.passed}/${caughtCritical.total} como CRITICAL`,
		`Cambios limpios con un CRITICAL: ${figures.cleanWithCritical}/${figures.cleanReviews} (${figures.cleanCriticals} CRITICAL)`,
		`WARNINGs: ${figures.warnings}`,
		`Repeticiones fallidas: ${figures.failed}`,
		`Coste: ${spanishDollars(figures.costTotal)} total, ${spanishDollars(figures.costPerReview)} por revisión`,
		'',
	];
}

function kindLines(kind: Kind, { baseline, cases, pillars }: TerminalKind) {
	const linesOf = kind === 'review' ? reviewCaseLines : caseLines;
	const lines = [`## ${kind}`, '', ...Object.entries(cases).flatMap(([id, data]) => linesOf(id, data)), ''];
	if (kind === 'review') lines.push(...reviewLines(cases));
	if (baseline === undefined) lines.push(NO_BASELINE_LINE, '');
	else if (pillars !== undefined) lines.push(...PILLARS.map((name) => terminalPillarLine(name, pillars[name])), '');
	return lines;
}

export function formatTerminalSummary({ commit, model, reps, kinds, expectationText }: TerminalSummary) {
	const lines = [`Evaluación ${commit.slice(0, SHORT_COMMIT_LENGTH)} · modelo ${model} · ${reps} ${reps === 1 ? 'repetición' : 'repeticiones'}`, ''];
	for (const [kind, data] of kindsInOrder(kinds)) lines.push(...kindLines(kind, data));
	if (expectationText !== undefined) lines.push(expectationText);
	return `${lines.join('\n').trimEnd()}\n`;
}
