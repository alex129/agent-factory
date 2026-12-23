#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

function releaseAssetUrl() {
	const { version, repository } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
	const url = repository.url.replace(/^git\+/, '').replace(/\.git$/, '');
	return `${url}/releases/download/v${version}/agent-factory.tgz`;
}

function launch(args) {
	const bundle = fileURLToPath(new URL('../dist/agent-factory.mjs', import.meta.url));
	const result = existsSync(bundle)
		? spawnSync(process.execPath, [bundle, ...args], { stdio: 'inherit' })
		: spawnSync('npx', ['--yes', releaseAssetUrl(), ...args], {
				stdio: 'inherit',
				env: { ...process.env, npm_config_allow_remote: 'all' },
				shell: process.platform === 'win32',
			});
	if (result.error) {
		process.stderr.write(`agent-factory: could not start: ${result.error.message}\n`);
	}
	process.exitCode = result.status ?? 1;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
	launch(process.argv.slice(2));
}
