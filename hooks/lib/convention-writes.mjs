import { readFileSync, realpathSync } from 'node:fs';
import { projectRoot } from './project-root.mjs';
import { bindingUnavailableMessage, loadAgentFactoryBinding } from './scoped-runs.mjs';
import { isNonEmptyString, readings, realPath, writeTargets } from './write-targets.mjs';

const METRICS_FILE = '.agent-runs/metrics_none.md';

function protectedPaths(binding) {
	return binding.conventions;
}

function allowedPaths(root) {
	return [];
}

function rejection(target, cwd, context) {
	return undefined;
}

function run() {
	const payload = JSON.parse(readFileSync(0, 'utf8'));
	const root = realpathSync(projectRoot(payload, process.env));
	let binding;
	try {
		binding = loadAgentFactoryBinding(root);
	} catch {
		process.stderr.write(`Blocked: ${bindingUnavailableMessage}\n`);
		process.exitCode = 2;
		return;
	}
	const context = { root, protectedPaths: protectedPaths(binding), allowedPaths: allowedPaths(root), metricsFile: METRICS_FILE, realPath, readings };
	const cwd = isNonEmptyString(payload?.cwd) ? payload.cwd : root;
	const rejected = writeTargets(payload?.tool_input ?? {})
		.map((target) => ({ path: target.path, reason: rejection(target, cwd, context) }))
		.find((verdict) => verdict.reason !== undefined);
	if (rejected === undefined) return;
	process.stderr.write(`Blocked: ${rejected.reason}\nTarget rejected: ${rejected.path}\n`);
	process.exitCode = 2;
}

run();
