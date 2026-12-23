import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RoundFinding } from '../review-consolidate/model.ts';
import { RUNS } from '../run-state/record.ts';
import { environment, environmentOfFile, environmentsOf, unique } from './environments.ts';
import { digested, read, runFiles } from './io.ts';
import { boardCount } from './plan.ts';
import { changedSince } from './repository.ts';
import type { Run } from './types.ts';

const ARTBOARDS_PER_GROUP = 6;

export type DesignGroup = { env: string; group: number; total: number };

export type Scope = { files: string[]; touched: string[]; reviewers: string[]; security: boolean; groups: DesignGroup[] };

function designGroups(run: Run, change: string, envs: string[]): DesignGroup[] {
	const total = Math.ceil(boardCount(run, change) / ARTBOARDS_PER_GROUP);
	return envs
		.filter((id) => environment(run, id)?.ui !== undefined)
		.flatMap((id) => Array.from({ length: total }, (_, position) => ({ env: id, group: position + 1, total })));
}

export function roundFindings(run: Run, change: string, round: number): RoundFinding[] {
	const text = read(run, `${RUNS}/review_${change}_r${round}.md`);
	const body = text.match(/^```json findings\n([\s\S]*?)\n```/m)?.[1];
	return body === undefined ? [] : JSON.parse(body);
}

function captureChanged(run: Run, report: string): boolean {
	const sums = [...read(run, report).matchAll(/^([0-9a-f]{64})\s+\*?(\S+)/gm)];
	if (sums.length === 0) return true;
	return sums.some(([, sum, path]) => {
		const file = join(run.cwd, path);
		return !existsSync(file) || createHash('sha256').update(readFileSync(file)).digest('hex') !== sum;
	});
}

function detectedEnvironments(run: Run): string[] {
	const first = runFiles(run, new RegExp(`^digest_${run.change}_[a-z0-9-]+\\.md$`))[0];
	const id = first?.match(/_([a-z0-9-]+)\.md$/)?.[1];
	return id === undefined ? [] : [id];
}

export function holdingEnvironments(run: Run, ids: (string | undefined)[]): string[] {
	const holding = digested(run, unique(ids));
	return holding.length > 0 ? holding : detectedEnvironments(run);
}

const reportRound = (path: string) => Number(path.match(/_r(\d+)_/)?.[1]);

function needsDesignReview(run: Run, change: string, previous: RoundFinding[], { env, group }: DesignGroup): boolean {
	const source = `design_${env}-g${group}`;
	if (previous.some((finding) => finding.sources.includes(source))) return true;
	const reports = runFiles(run, new RegExp(`^review_${change}_r\\d+_${source}\\.md$`));
	const latest = reports.sort((left, right) => reportRound(left) - reportRound(right)).at(-1);
	return latest !== undefined && captureChanged(run, latest);
}

export function panelScope(run: Run, change: string, round: number, base: string): Scope {
	const files = changedSince(run, base);
	const touched = digested(run, unique(files.map((file) => environmentOfFile(run, file))));
	const secured = (id: string) => environment(run, id)?.security_review === true;
	if (round === 1) {
		const reviewers = touched.length > 0 ? touched : detectedEnvironments(run);
		return { files, touched, reviewers, security: touched.some(secured), groups: designGroups(run, change, touched) };
	}
	const previous = roundFindings(run, change, round - 1);
	const open = previous.flatMap((finding) => [
		...finding.sources.filter((source) => source.startsWith('reviewer_')).map((source) => source.slice('reviewer_'.length)),
		environmentOfFile(run, finding.file),
	]);
	const reviewers = holdingEnvironments(run, [...touched, ...open]);
	const security = touched.some(secured) || previous.some((finding) => finding.sources.includes('security'));
	const uiEnvs = environmentsOf(run.binding).map((entry) => entry.id);
	const groups = designGroups(run, change, uiEnvs).filter((group) => needsDesignReview(run, change, previous, group));
	return { files, touched, reviewers, security, groups };
}
