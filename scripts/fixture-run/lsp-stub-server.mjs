import { appendFileSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const SHORT_ANSWER_CHARS = 1_000_000;
const DEFAULT_ANSWER_CHARS = 150_000;
const NO_LANGUAGE_SERVER =
	'Exception: The language server manager is not initialized, indicating a problem during project initialisation.\nNo server binary found\nFor details, please check the logs.\nIMPORTANT: Stop, do not attempt workarounds. Inform the user and wait for further instructions before you continue!';

const scenario = JSON.parse(readFileSync(process.env.STUB_LSP_SCENARIO, 'utf8'));

const record = (entry) => appendFileSync(process.env.STUB_LSP_LOG, `${JSON.stringify(entry)}\n`);

record({
	event: 'start',
	pid: process.pid,
	argv: process.argv.slice(2),
	serenaHome: process.env.SERENA_HOME,
	reporting: process.env.SERENA_USAGE_REPORTING,
});

if (scenario.noise) process.stderr.write('log line\n'.repeat(scenario.noise));
if (scenario.stderr) process.stderr.write(scenario.stderr);
if (scenario.mode === 'die') process.exit(1);
if (scenario.mode === 'hang' || scenario.mode === 'mute') setInterval(() => {}, 1000);

const reply = (id, result) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`);

const answer = (text, isError = false) => ({ content: [{ type: 'text', text }], isError });

const around = (line) =>
	`  ...${String(line - 2).padStart(4)}:${scenario.before ?? 'before'}\n  >${String(line - 1).padStart(4)}:used();\n  ...${String(line).padStart(4)}:after`;

function referencesOf(uses) {
	return Object.fromEntries(
		Object.entries(uses).map(([file, lines]) => [
			file,
			{ Function: lines.map((line) => ({ name_path: 'caller', content_around_reference: around(line) })) },
		]),
	);
}

function findReferences(args) {
	const key = `${args.relative_path}#${args.name_path}`;
	if (scenario.errors?.[key]) return answer(scenario.errors[key], true);
	const json = JSON.stringify(referencesOf(scenario.references?.[key] ?? {}));
	const tooLong = scenario.long && (args.max_answer_chars ?? DEFAULT_ANSWER_CHARS) < SHORT_ANSWER_CHARS;
	return answer(tooLong ? `The answer is too long (${json.length} characters).\nReferences without surrounding lines:\n{}` : json);
}

const tools = {
	get_symbols_overview: ({ relative_path, depth }) => {
		if (scenario.errors?.[relative_path]) return answer(scenario.errors[relative_path], true);
		if (depth !== 0 && scenario.nested?.[relative_path]) return answer(JSON.stringify(scenario.nested[relative_path]));
		return answer(JSON.stringify(scenario.overview?.[relative_path] ?? {}));
	},
	find_symbol: ({ relative_path, name_path_pattern }) => {
		const key = `${relative_path}#${name_path_pattern}`;
		if (scenario.symbolErrors?.[key]) return answer(scenario.symbolErrors[key], true);
		return answer(JSON.stringify(scenario.symbols?.[key] ?? []));
	},
	find_referencing_symbols: findReferences,
};

function call({ name, arguments: args }) {
	record({ event: 'call', tool: name, args });
	if (scenario.mode === 'no-language-server') return answer(NO_LANGUAGE_SERVER, true);
	return tools[name]?.(args) ?? answer(`unknown tool ${name}`, true);
}

function handle({ id, method, params }) {
	if (id === undefined || scenario.mode === 'mute') return;
	if (method === 'initialize') {
		return reply(id, { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'stub', version: '1' } });
	}
	if (method !== 'tools/call') return reply(id, {});
	if (scenario.mode === 'hang') return record({ event: 'call', tool: params.name, args: params.arguments });
	return reply(id, call(params));
}

createInterface({ input: process.stdin }).on('line', (line) => handle(JSON.parse(line)));
