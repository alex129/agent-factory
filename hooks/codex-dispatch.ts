import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BLOCK_STATUS, block, errorMessage, isEntry, readInput } from './lib/hook-entry.ts';
import { lenientPayload, lenientText } from './lib/payload.ts';
import { gitTopLevel } from './lib/project-root.ts';

const DEFAULT_ROLE = 'orchestrator';
const CODEX_GUARD = 'danger-guard';
const MISSING_HOOK_STATUS = 127;

type Dispatch = {
	global: string[];
	project_global: string[];
	roles: Record<string, string[]>;
	project_roles: Record<string, string[]>;
};

type Step = { program: string; script: string; args: string[]; env: NodeJS.ProcessEnv };

const own = (lists: Record<string, string[]>, role: string) => (Object.hasOwn(lists, role) ? lists[role] : undefined);

function coreHooks(root: string) {
	const installed = join(root, '.agent-factory', 'bin', 'hooks');
	if (root !== '' && existsSync(installed) && statSync(installed).isDirectory()) return { directory: installed, extension: '.mjs' };
	const self = fileURLToPath(import.meta.url);
	return { directory: dirname(self), extension: extname(self) };
}

function stepsFor(root: string, role: string): Step[] {
	const dispatch: Dispatch = JSON.parse(readFileSync(join(root || '.', '.codex', 'hooks', 'dispatch.json'), 'utf8'));
	const { directory, extension } = coreHooks(root);
	const core = (entry: string): Step => {
		const [name, ...args] = entry.trim().split(/\s+/);
		const env = name === CODEX_GUARD ? { ...process.env, HARNESS_PROVIDER: 'codex' } : process.env;
		return { program: process.execPath, script: join(directory, `${name}${extension}`), args, env };
	};
	const project = (entry: string): Step => {
		const [name, ...args] = entry.trim().split(/\s+/);
		return { program: 'bash', script: join(root || '.', 'harness', 'hooks', `${name}.sh`), args, env: process.env };
	};
	return [
		...dispatch.global.map(core),
		...dispatch.project_global.map(project),
		...(own(dispatch.roles, role) ?? dispatch.roles[DEFAULT_ROLE]).map(core),
		...(own(dispatch.project_roles, role) ?? []).map(project),
	];
}

function runStep({ program, script, args, env }: Step, input: string): boolean {
	if (!existsSync(script)) {
		process.stderr.write(`codex-dispatch cannot run the missing hook ${script}\n`);
		process.exitCode = MISSING_HOOK_STATUS;
		return true;
	}
	const result = spawnSync(program, [script, ...args], { input, env, encoding: 'utf8', stdio: ['pipe', 'pipe', 'inherit'] });
	if (result.status !== 0) {
		process.exitCode = result.status ?? BLOCK_STATUS;
		return true;
	}
	const output = result.stdout.replace(/\n+$/, '');
	if (output !== '') process.stdout.write(output);
	return output !== '';
}

function dispatch() {
	const input = readInput();
	const payload = lenientPayload(input);
	const role = lenientText(payload, 'agent_type') || lenientText(payload, 'agentType') || DEFAULT_ROLE;
	for (const step of stepsFor(gitTopLevel(process.cwd()), role)) {
		if (runStep(step, input)) return;
	}
}

if (isEntry(import.meta.url)) {
	try {
		dispatch();
	} catch (error) {
		block(`codex-dispatch could not run the hooks: ${errorMessage(error)}`);
	}
}
