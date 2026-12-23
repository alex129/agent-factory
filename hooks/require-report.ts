import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { block, isEntry, readInput } from './lib/hook-entry.ts';
import { lenientText, type Payload, parsePayload } from './lib/payload.ts';
import { gitTopLevel } from './lib/project-root.ts';

const HINT =
	'escribe el informe con Write en la ruta de tu prompt, declara tu respuesta con el comando `Reply:` de tu fichero de lanzamiento (o, si no tienes ninguno, con `node .agent-factory/bin/run-state.mjs reply <informe> <palabra>`) y entrega solo el bloque de estado `<palabra> -> <ruta>`';
const REPLY_LINE = /^(done|blocked|intent|APPROVED|CHANGES_REQUESTED) -> (.+)$/;
const REPORT_PATH = /^(?:.*\/)?\.agent-runs\/.*\.md$/;
const MAX_LINES = 5;
const REJECTION_STATUS = 2;

type Reply = { word: string; path: string; base: string };

function formRejection(message: string) {
	const [first] = message.split('\n');
	const reply = REPLY_LINE.exec(first);
	if (reply === null) return 'la primera línea del mensaje no es `<palabra> -> <ruta>`';
	if (!REPORT_PATH.test(reply[2])) return `la ruta ${reply[2]} no es un informe bajo .agent-runs/ (.md)`;
	const lines = message.split('\n').length;
	return lines > MAX_LINES ? `el mensaje tiene ${lines} líneas (máximo ${MAX_LINES})` : undefined;
}

function reportRejection({ word, path, base }: Reply) {
	const file = resolve(base, path);
	if (!existsSync(file) || !statSync(file).isFile()) return `el informe ${path} no existe`;
	if (readFileSync(file, 'utf8').split('\n')[0] === 'Status: in progress') return `el informe ${path} sigue en \`Status: in progress\``;
	const runState = join(base, '.agent-factory', 'bin', 'run-state.mjs');
	if (!existsSync(runState)) return undefined;
	const check = spawnSync(process.execPath, [runState, 'check-reply', path, word], { cwd: base, encoding: 'utf8' });
	return check.status === REJECTION_STATUS ? `${check.stdout}${check.stderr}`.replace(/\n+$/, '') : undefined;
}

function baseDirectory(payload: Payload) {
	const directory = lenientText(payload, 'cwd') || process.env.CLAUDE_PROJECT_DIR || process.cwd();
	return gitTopLevel(directory) || directory;
}

function rejectionOf(payload: Payload) {
	if (lenientText(payload, 'tool_name') !== 'SubagentHandback' || lenientText(payload, 'agent_type') === 'Explore') return undefined;
	const message = lenientText(payload, 'tool_input', 'message');
	const malformed = formRejection(message);
	if (malformed !== undefined) return malformed;
	const [, word, path] = REPLY_LINE.exec(message.split('\n')[0]) ?? [];
	return reportRejection({ word, path, base: baseDirectory(payload) });
}

if (isEntry(import.meta.url)) {
	try {
		const reason = rejectionOf(parsePayload(readInput()));
		if (reason !== undefined) block(`${reason}; ${HINT}`);
	} catch {
		process.exitCode = 0;
	}
}
