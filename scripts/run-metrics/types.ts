import type { JsonRecord } from '../../hooks/lib/json-lines.ts';

export interface UsageEvent {
	timestamp: string;
	sessionId: string;
	agentId?: string | null;
	querySource?: string | null;
	model?: string | null;
	input?: number;
	output?: number;
	cacheRead?: number;
	cacheCreation?: number;
}

export interface Bucket {
	input: number;
	output: number;
	cacheRead: number;
	cacheCreation: number;
	cacheRatio?: number | null;
	agents?: number;
}

export type Buckets = Record<string, Bucket>;

export type AgentTypes = Map<string, string>;

export interface RoleModelGroup {
	role: string;
	model: string;
	events: UsageEvent[];
}

export interface MeasuredEvents {
	unmeasuredReason: null;
	runEvents: UsageEvent[];
	agentTypes: AgentTypes;
}

export type CollectedRun = MeasuredEvents | { unmeasuredReason: string; runEvents?: undefined; agentTypes?: undefined };

export interface RoleModelRow extends Bucket {
	role: string;
	model: string;
	requests: number;
	agents: number;
	peakContext: number;
}

export interface TokenSummary {
	total: Bucket | null;
	byRole: Buckets | null;
	byModel: Buckets | null;
	unmeasuredReason: string | null;
	byRoleModel?: RoleModelRow[] | null;
}

export interface TotalCost {
	dollars: number | null;
	partial: boolean;
}

export interface RunCosts {
	byRole: Record<string, number | null>;
	byRoleModel: (number | null)[];
	total: TotalCost;
}

export interface Rates {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
}

export interface LongContextRates extends Rates {
	threshold: number;
}

export interface ModelPrice extends Rates {
	longContext?: LongContextRates;
}

export interface PriceTable {
	models?: Record<string, ModelPrice>;
}

export interface Span {
	start: string | null;
	end: string | null;
	idleMinutes?: number | null;
}

export interface Severities {
	critical: number;
	warning: number;
}

export interface Round extends Severities {
	n: number;
	kind: string | null;
	start: string | null;
	end: string | null;
	confirmedCritical: number;
	refuted: number;
	byLens: Record<string, Severities>;
}

export interface DiffCounts {
	files: number;
	added: number;
	removed: number;
}

export interface RunIdentity {
	issue: string | null;
	change: string | null;
	lane: string | null;
	size: string | null;
	context: string | null;
	harnessVersion: string | null;
}

export interface RunOutcome extends RunIdentity {
	environments: string[] | null;
	verdict: string | null;
	endReason: string | null;
	phases: Record<string, Span>;
	counts: Record<string, number>;
}

export interface RefsRecord {
	form: 'symbols' | 'changed';
	symbols: number;
	references: number;
	newFiles: number;
	empty: number;
	ms: number;
	ok: boolean;
}

export interface LspTotals {
	calls: number;
	failed: number;
	symbols: number;
	references: number;
	newFiles: number;
	empty: number;
	ms: number;
}

export interface RunMetricsBlock extends RunOutcome {
	v: number;
	rounds: Round[];
	diff: DiffCounts | null;
	tokens: TokenSummary;
	lsp?: LspTotals;
	nullReasons: Record<string, string>;
}

export interface BlockInputs {
	metricsText: string | null;
	events: JsonRecord[] | null;
	sessionLog: string | null;
	codex: boolean;
	refsLog?: string | null;
}

export interface PullRequest {
	number: number;
	body: string | null;
	head?: string;
}

export interface WorkflowRun {
	name: string;
	createdAt: string | null;
	firstJobStartedAt: string | null;
	updatedAt: string | null;
}

export interface MeasuredPullRequest {
	pullRequest: PullRequest;
	run: RunMetricsBlock;
}

export interface Writer {
	write(text: string): unknown;
}

export interface Output {
	stdout: Writer;
	stderr: Writer;
}
