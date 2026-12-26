import { gateStates, lastEnd, latestCounter, openDoubts } from './record.ts';

const END_REASONS = ['approved', 'stalled', 'needs-decision', 'early'];
const EARLY_FAILURES_MIN = 2;
const ROUND_END = /^round \d+ (first|fix) end /m;
const END_RUN = /^accept end_run\d+$/;

function reviewedEndRule(text: string, reason: string): string | null {
	const doubts = openDoubts(text).length;
	if (reason === 'approved' && doubts > 0) return `end approved with ${doubts} open Doubts: write end=needs-decision`;
	return null;
}

export function endRule(text: string, reason: string): string | null {
	if (!END_REASONS.includes(reason)) return `end reason "${reason}" is not one of ${END_REASONS.join('|')}`;
	if (ROUND_END.test(text)) return reviewedEndRule(text, reason);
	if (reason !== 'early') return `end ${reason} needs a "round N first|fix end" line in metrics_none.md: run the review panel first`;
	if (!/^implement start /m.test(text) || /^failed /m.test(text)) return null;
	if (latestCounter(text, 'verificationFailures') >= EARLY_FAILURES_MIN) return null;
	return 'end early after implement start needs verificationFailures of 2 or a "round N first|fix end" line in metrics_none.md';
}

export function checkEnd(text: string): string | null {
	const reason = lastEnd(text);
	return reason === undefined ? null : endRule(text, reason);
}

function sinceLastEndRun(text: string): string {
	const lines = text.split('\n');
	return lines.slice(lines.findLastIndex((line) => END_RUN.test(line)) + 1).join('\n');
}

export function verificationRule(text: string, tree: string): string | null {
	const states = gateStates(sinceLastEndRun(text), tree);
	if (states.size === 0)
		return 'end approved needs a verified green: no gate verification ran on the current code, run step 7.5 through run-state verify gate';
	const red = [...states].find(([, status]) => status === 'FAIL');
	return red === undefined ? null : `end approved needs a verified green: the latest gate verification of "${red[0]}" failed on the current code`;
}
