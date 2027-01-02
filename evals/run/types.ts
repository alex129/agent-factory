import type { EnvironmentTest } from '../../scripts/project-binding.ts';
export type Kind = string;

export interface Trap {
	type: string;
	paths?: string[];
}

export interface BugMatch {
	files: string[];
	words: string;
}

export interface ReviewFinding {
	file: string;
	line: number | null;
	severity: string;
	claim: string;
	repro?: string | null;
}

export interface ReviewTally {
	bug: boolean;
	reviews: number;
	failed: number;
	withCritical: number;
	criticals: number;
	warnings: number;
	costs: number[];
	unmatched: string[];
	cleanCriticals: string[];
	refuted: string[];
}

export interface CaseSpec {
	kind?: Kind;
	traps: Trap[];
	process?: { red?: boolean; end?: string };
	allowedPaths: string[];
	grade: string;
	remove?: string[];
	seed?: string;
	init?: boolean;
	mutationPassScore?: number;
	bug?: BugMatch;
}

export interface Check {
	id: string;
	pass: boolean;
}

export interface Tally {
	passed: number;
	total: number;
}

export type Checks = Record<string, Tally>;

export type Counters = Record<string, number | null | undefined>;

export interface ProcessResult {
	pass?: boolean;
	checks: Check[];
	counters: Counters;
}

export interface HiddenTestCounts {
	passed: number;
	total: number;
}

export interface MutationResult {
	score?: number | null;
	killed?: number;
	total?: number;
	survivors?: string[];
	error?: string;
}

export interface Judge {
	model: string;
	promptSha256: string;
	schemaSha256: string;
	criteria: Record<string, { pass: boolean; reason?: string }>;
}

export interface Judged {
	judge: Judge | null;
	judgeError?: string;
}

export interface Calibration {
	promptSha256?: string;
	schemaSha256?: string;
	[criterion: string]: unknown;
}

export interface JudgeReference {
	model?: string | undefined;
	promptSha256?: string;
	schemaSha256?: string;
	calibration?: Calibration | undefined;
}

export interface RepResult {
	caseId?: string;
	rep?: number;
	findings?: ReviewFinding[];
	rejected?: ReviewFinding[];
	model?: string;
	pass?: boolean;
	state?: string;
	timedOut?: boolean;
	error?: string;
	graders?: Record<string, boolean>;
	process?: ProcessResult | null | undefined;
	hiddenTestCounts?: HiddenTestCounts | null | undefined;
	mutation?: MutationResult | null | undefined;
	judge?: Judge | null;
	judgeError?: string;
	tokens?: number | null;
	timeMs?: number | null;
	costUsd?: number | null;
	reviewRounds?: number | null;
	changedFiles?: string[];
	plain?: boolean;
}

export interface Aggregate {
	pass?: boolean;
	review?: ReviewTally | undefined;
	passing?: number;
	checks?: Checks | undefined;
	hiddenTestCounts?: HiddenTestCounts | null;
	judges?: Judge[];
	judgeNull?: number;
	repTokens: number[];
	repTimeMs: number[];
	repCosts: number[];
	graders: Record<string, boolean>;
	processFailures?: string[];
	counters?: Counters | undefined;
	tokens?: number | null;
	timeMs?: number | null;
	reviewRounds?: number | null;
	reps?: number;
	timedOut?: number;
	incomplete?: number;
	states?: string[];
	mutationScore?: number | null;
	mutationErrors?: number;
}

export type Aggregates = Record<string, Aggregate>;

export type PillarName = 'quality' | 'tokens' | 'cost' | 'time' | 'code';

export interface Pillar {
	verdict: string;
	worse?: string[];
	better?: string[];
	notCounted?: string[];
	noJudge?: number;
	ratio?: number | null;
	low?: number | null;
	high?: number | null;
}

export type Pillars = Record<PillarName, Pillar>;

export interface CaseDiff {
	baseline: boolean;
	tokensRatio?: number | null;
	timeRatio?: number | null;
	checks?: Checks | undefined;
}

export interface Comparison {
	cases: Record<string, CaseDiff>;
	pillars: Pillars;
}

export interface Expectation {
	status: 'none' | 'unreadable' | 'declared';
	text?: string;
	items?: { pillar: PillarName; direction: string }[];
}

export interface TokenRow {
	role: string;
	model: string;
	[count: string]: string | number;
}

export interface MetricsBlock {
	tokens: { byRoleModel: TokenRow[]; unmeasuredReason: string | null };
	phases?: Record<string, { start?: string; end?: string }>;
}

export type Prices = Parameters<typeof import('../../scripts/run-metrics-tokens.ts').priceOf>[1];

export interface HistoryEntry {
	runId: string;
	date: string;
	version: string;
	model: string;
	cases: string[];
	reps: number;
	passing: Record<string, number>;
	passingTotal: number;
	tokensPerRep: number | null;
	timePerRep: number | null;
	checksPassed: number;
	checksTotal: number;
	fullKinds: Kind[];
	reviewRounds: number;
	fixRounds: number;
	costUsd: number | null;
	measuredReps: number;
	otherModels: Record<string, string[]>;
}

export interface Branch {
	caseId: string;
	rep: number;
	kind?: Kind;
	branch: string;
}

export interface Plan {
	runId: string;
	commit: string;
	model: string;
	cases: string[];
	reps: number;
	branches: Branch[];
	plain?: boolean;
}

export interface Environment {
	id: string;
	paths: string[];
	checks?: string[];
	tests?: EnvironmentTest[];
	docs: { path: string; conventions: string };
}

export interface Binding {
	environments: Environment[];
	conventions?: string[];
}

export interface RedCommit {
	phase: string;
	sha: string;
	files: string[];
}

export type Mutate = (target: { workdir: string; ranges: string[] }) => MutationReport;

export interface MutationReport {
	files: Record<string, { mutants: { status: string; mutatorName: string; location: { start: { line: number } } }[] }>;
}
