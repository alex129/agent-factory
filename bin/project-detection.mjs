import { spawnSync } from 'node:child_process';

export function detectProject(projectRoot, { run = spawnSync } = {}) {
	return { binding: {}, baseBranchCandidates: [] };
}

export function deriveTelemetry(productName) {
	throw new Error('not implemented');
}
