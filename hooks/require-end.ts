import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { block, isEntry, readInput } from './lib/hook-entry.ts';
import { lenientText, parsePayload } from './lib/payload.ts';
import { gitTopLevel } from './lib/project-root.ts';

const CHECK_RUN_FOREIGN_STATUS = 2;

function lastOpenPhase(metrics: string) {
	const open = new Map<string, number>();
	let order = 0;
	for (const line of metrics.split('\n')) {
		const [phase, event] = line.trim().split(/\s+/);
		if (event === 'start') open.set(phase, ++order);
		if (event === 'end') open.delete(phase);
	}
	return [...open].sort(([, first], [, second]) => first - second).at(-1)?.[0] ?? 'none';
}

function runStateScript(root: string, operation: string, stdio: 'ignore' | 'inherit') {
	const script = join(root, '.agent-factory', 'bin', 'run-state.mjs');
	return spawnSync(process.execPath, [script, operation], { cwd: root, stdio: ['ignore', stdio, stdio] }).status;
}

function openRunMetrics(input: string): { root: string; metrics: string } | undefined {
	const payload = parsePayload(input);
	if (lenientText(payload, 'stop_hook_active') === 'true') return undefined;
	const directory = resolve(lenientText(payload, 'cwd') || '.');
	const root = gitTopLevel(directory) || directory;
	const file = join(root, '.agent-runs', 'metrics_none.md');
	const transcript = lenientText(payload, 'transcript_path');
	if (!existsSync(file) || transcript === '' || !readFileSync(transcript, 'utf8').includes('metrics_none.md')) return undefined;
	if (!existsSync(join(root, '.agent-factory', 'bin', 'run-state.mjs'))) return undefined;
	return { root, metrics: readFileSync(file, 'utf8') };
}

function decide(input: string) {
	const run = openRunMetrics(input);
	if (run === undefined || runStateScript(run.root, 'check-run', 'ignore') === CHECK_RUN_FOREIGN_STATUS) return;
	if (run.metrics.split('\n').some((line) => line.startsWith('end '))) {
		if (runStateScript(run.root, 'check-end', 'inherit') !== 0) process.exitCode = 2;
		return;
	}
	block(
		`The run has not reached its end: .agent-runs/metrics_none.md has no \`end\` line (last phase started and not ended: ${lastOpenPhase(run.metrics)}). Steps 7.5, 7.8, 8–9 and 10 run at every size and with every exemption. Continue from that phase and write \`end <reason>\` at step 10 (or \`end early\` / \`end needs-decision\` on a step-5 stop).`,
	);
}

if (isEntry(import.meta.url)) {
	try {
		decide(readInput());
	} catch {
		process.exitCode = 0;
	}
}
