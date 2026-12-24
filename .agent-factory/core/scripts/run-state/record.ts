export const RUNS = '.agent-runs';
export const METRICS = `${RUNS}/metrics_none.md`;
export const REPLY_WORDS = ['done', 'blocked', 'intent', 'APPROVED', 'CHANGES_REQUESTED'];
export const ENTRY_PREFIXES: Record<string, string> = { decision: 'd', followup: 'f', doubt: 'q' };

export const stamp = (now: () => Date) => `${now().toISOString().slice(0, 19)}Z`;

export const withNewline = (text: string) => (text === '' || text.endsWith('\n') ? text : `${text}\n`);

export const launchLine = (name: string, attempt: number | string) => `launch ${name} ${attempt}`;
export const replyLine = (report: string, word: string) => `reply ${report} ${word}`;
export const acceptLine = (name: string) => `accept ${name}`;
export const failedLine = (name: string) => `failed ${name}`;
export const closeLine = (id: string, reason: string) => `close ${id} ${reason}`;
export const entryLine = (kind: string, id: string) => `${kind} ${id}`;
export const endLine = (reason: string) => `end ${reason}`;
export const verifyLine = (kind: string, passed: boolean, tree: string, command: string) =>
	`verify ${kind} ${passed ? 'PASS' : 'FAIL'} ${tree} ${command}`;
export const verifyAcceptLine = (tree: string, command: string, file: string) => `verify accept ${tree} ${command} ${file}`;

export const replyCommandLine = (report: string, record: string) =>
	`Reply: node .agent-factory/bin/run-state.mjs reply ${report} <word> --record ${record}`;

export function declaredReply(launch: string) {
	const declared = launch.match(/^Reply: .* reply (\S+) <word> --record (\S+)$/m);
	return declared === null ? undefined : { report: declared[1], record: declared[2] };
}

export function attemptsOf(text: string, name: string): number {
	const lines = text.matchAll(new RegExp(`^launch ${name} (\\d+)$`, 'gm'));
	return Math.max(0, ...[...lines].map((match) => Number(match[1])));
}

export const launchPrefix = (name: string) => `launch ${name}`;

const lastLaunchIndex = (lines: string[], name: string) => lines.findLastIndex((line) => line.startsWith(launchPrefix(`${name} `)));

export function replyWordOf(text: string, name: string, report: string): string | undefined {
	const lines = text.split('\n');
	const launched = lastLaunchIndex(lines, name);
	if (launched === -1) return undefined;
	const prefix = replyLine(report, '');
	return lines
		.slice(launched + 1)
		.findLast((line) => line.startsWith(prefix))
		?.slice(prefix.length);
}

export function hasReplyAfterLaunch(text: string, name: string, reply: string): boolean {
	const lines = text.split('\n');
	return lines.slice(lastLaunchIndex(lines, name) + 1).includes(reply);
}

export const isAccepted = (text: string, name: string) => text.split('\n').includes(acceptLine(name));

export const hasVerifyAccept = (text: string, command: string, file: string) => text.includes(`${command} ${file}\n`);

export const hasAcceptedCycle = (text: string, suffix: string) => new RegExp(`^${acceptLine(`cycle${suffix}`)}(-r\\d+)?$`, 'm').test(text);

export function verificationMarks(text: string) {
	return [...text.matchAll(/^accept (\S+)_verification(\d+)$/gm)].map((match) => ({ label: match[1], number: Number(match[2]) }));
}

export function gateStates(text: string, tree: string): Map<string, string> {
	const states = new Map<string, string>();
	for (const line of text.split('\n')) {
		const gate = line.match(/^verify gate (PASS|FAIL) (\S+) (.+)$/);
		if (gate !== null && gate[2] === tree) {
			states.set(gate[3], gate[1]);
			continue;
		}
		const accept = line.match(/^verify accept (\S+) (.+) \S+$/);
		if (accept !== null && accept[1] === tree && states.get(accept[2]) === 'FAIL') states.set(accept[2], 'ACCEPTED');
	}
	return states;
}

export function latestCounter(text: string, counter: string): number {
	const matches = [...text.matchAll(new RegExp(`^${counter} (\\d+)\\s*$`, 'gm'))];
	return matches.length === 0 ? 0 : Number(matches[matches.length - 1][1]);
}

export const registeredIds = (text: string) => [...text.matchAll(/^(?:decision|followup|doubt) ([dfq]\d+)\s*$/gm)].map((match) => match[1]);

export const closedIds = (text: string) => [...text.matchAll(/^close ([dfq]\d+) \S+\s*$/gm)].map((match) => match[1]);

export function openDoubts(text: string): string[] {
	const closed = closedIds(text);
	return [...text.matchAll(/^doubt (q\d+)\s*$/gm)].map((match) => match[1]).filter((id) => !closed.includes(id));
}

export function lastEnd(text: string): string | undefined {
	const line = text
		.split('\n')
		.filter((item) => item.startsWith('end '))
		.at(-1);
	return line?.split(' ')[1]?.trim();
}

export const recordedBranch = (text: string) => text.match(/^branch (.+)$/m)?.[1].trim();

export const recordedIssue = (text: string) => text.match(/^issue (.*)$/m)?.[1].trim();

export const recordedBase = (text: string) => [...text.matchAll(/^base (\S+)\s*$/gm)].at(-1)?.[1];

export const recordedEpic = (text: string) => text.match(/^epic (\S+)\s*$/m)?.[1];

export const isSingleWord = (value: string) => /^\S+$/.test(value);

export const isSafeSegment = (value: string) => !['', '.', '..'].includes(value) && !/[/\\]/.test(value);

export const recordedHarnessVersion = (text: string) => text.match(/^harnessVersion (\S+)\s*$/m)?.[1];

export function checkRun(text: string, branch: string | null): string | null {
	const recorded = recordedBranch(text);
	if (recorded === undefined || branch === null || recorded === branch) return null;
	return `${METRICS} belongs to branch ${recorded}, not to ${branch}`;
}
