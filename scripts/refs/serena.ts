import { createHash } from 'node:crypto';
import { setMaxListeners } from 'node:events';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { stringify } from 'yaml';
import { isNonEmptyString } from '../../hooks/lib/project-root.ts';
import { serverCauseIn, serverErrorLine } from './text.ts';

const COMMAND_VARIABLE = 'HARNESS_LSP_COMMAND';
const DEFAULT_COMMAND = 'uvx';
const SERENA_PACKAGE = 'serena-agent==2.1.0';
const IGNORED_PATHS = ['.agent-factory/', '.claude/', '.codex/'];
const NO_LANGUAGE_SERVER = 'language server manager is not initialized';
const MAX_ANSWER_CHARS = 100_000_000;
const REQUEST_MARGIN_MS = 1000;
const HASH_LENGTH = 16;
const MS_PER_SECOND = 1000;
const STDERR_TAIL_CHARS = 4000;

export type Answer = { text: string; isError: boolean };

export type Session = { ask(tool: string, args: Record<string, unknown>): Promise<Answer>; close(): Promise<void> };

type Project = { root: string; languages: string[]; env: NodeJS.ProcessEnv; timeoutMs: number };

function writeState({ root, languages, env }: Project) {
	const hash = createHash('sha256').update(root).digest('hex').slice(0, HASH_LENGTH);
	const home = join(env.HOME || homedir(), '.cache', 'agent-factory', 'lsp', hash);
	const projectFolder = join(home, 'project');
	mkdirSync(projectFolder, { recursive: true });
	const config = join(home, 'serena_config.yml');
	if (!existsSync(config)) writeFileSync(config, stringify({ project_serena_folder_location: projectFolder, projects: [] }));
	const settings = { project_name: basename(root), language_servers: languages, read_only: true, ignored_paths: IGNORED_PATHS };
	writeFileSync(join(projectFolder, 'project.yml'), stringify(settings));
	return home;
}

const serverArguments = (root: string) => [
	'--from',
	SERENA_PACKAGE,
	'serena',
	'start-mcp-server',
	'--context',
	'claude-code',
	'--agent-interface',
	'tools',
	'--project',
	root,
	'--enable-web-dashboard',
	'false',
	'--open-web-dashboard',
	'false',
];

function transportOf(project: Project) {
	const configured = project.env[COMMAND_VARIABLE];
	const command = isNonEmptyString(configured) ? configured : DEFAULT_COMMAND;
	const env = { ...(project.env as Record<string, string>), SERENA_HOME: writeState(project), SERENA_USAGE_REPORTING: 'false' };
	const transport = new StdioClientTransport({ command, args: serverArguments(project.root), env, cwd: project.root, stderr: 'pipe' });
	let errorTail = '';
	transport.stderr?.on('data', (chunk) => {
		errorTail = `${errorTail}${chunk}`.slice(-STDERR_TAIL_CHARS);
	});
	const stop = transport.close.bind(transport);
	let stopping: Promise<void> | undefined;
	transport.close = () => {
		stopping ??= stop();
		return stopping;
	};
	return { command, transport, startupCause: () => serverCauseIn(errorTail) };
}

export async function openSession(project: Project): Promise<Session> {
	const { command, transport, startupCause } = transportOf(project);
	const signal = AbortSignal.timeout(project.timeoutMs);
	setMaxListeners(0, signal);
	const options = { signal, timeout: project.timeoutMs + REQUEST_MARGIN_MS };
	const client = new Client({ name: 'refs', version: '1' });
	const causeOf = (error: unknown) =>
		signal.aborted ? `time limit of ${project.timeoutMs / MS_PER_SECOND} s reached` : serverErrorLine((error as Error).message);
	try {
		await client.connect(transport, options);
	} catch (error) {
		const cause = causeOf(error);
		await transport.close();
		const written = startupCause();
		throw new Error(`cannot start ${command}: ${written === undefined ? cause : `${cause}: ${written}`}`);
	}
	return {
		async ask(tool, args) {
			const request = { name: tool, arguments: { ...args, max_answer_chars: MAX_ANSWER_CHARS } };
			const result = await client.callTool(request, undefined, options).catch((error) => {
				throw new Error(causeOf(error));
			});
			const text = (result.content as { text?: string }[]).map((part) => part.text ?? '').join('\n');
			if (result.isError !== true) return { text, isError: false };
			if (text.includes(NO_LANGUAGE_SERVER)) throw new Error(serverErrorLine(text));
			return { text: serverErrorLine(text), isError: true };
		},
		close: () => transport.close(),
	};
}
