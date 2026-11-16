import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

export function gitFreeEnv() {
	return Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
}

export function asOwnWorkTree(root) {
	const init = spawnSync('git', ['init', '--quiet', root], { encoding: 'utf8', env: gitFreeEnv() });
	assert.equal(init.status, 0, init.stderr);
	return root;
}
