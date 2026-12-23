// biome-ignore lint/style/noExcessiveLinesPerFile: pre-existing: removed by the refactor issue
import { spawnSync } from 'node:child_process';
import {
	appendFileSync,
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { joinArgv } from '../../hooks/lib/command-template.mjs';
import { declaredTemplates, matchesTemplate } from '../../hooks/lib/verify-wrapper.mjs';

const PHASES = ['plan', 'implement', 'verify', 'review', 'deliver', 'ci'];
const COUNTERS = ['fixRounds', 'verificationFailures'];
const ENTRY_PREFIXES = { decision: 'd', followup: 'f', doubt: 'q' };
const CLOSE_REASONS = { q: ['answered', 'resolved'], f: ['fixed'] };
const BATCH_PHASES = ['contract', 'contract-fix', 'red', 'red-fix', 'green', 'close', 'fix', 'fix-tests'];
const END_REASONS = ['approved', 'stalled', 'needs-decision', 'early'];
export const REPLY_WORDS = ['done', 'blocked', 'intent', 'APPROVED', 'CHANGES_REQUESTED'];
const EARLY_FAILURES_MIN = 2;
const IDENTITY_KEYS = ['issue', 'change', 'lane', 'size', 'environments', 'context', 'harnessVersion', 'conventions'];
const IDENTITY_FIXED = { change: 'none', lane: 'issue' };
const ROUND_END = /^round \d+ (first|fix) end /m;

class Refusal extends Error {}

const metricsPath = (cwd) => join(cwd, '.agent-runs', 'metrics_none.md');

const entryPath = (cwd, id) => join(cwd, '.agent-runs', `entry_${id}.md`);

const repositoryPath = (root, path) => relative(root, resolve(root, path)).split(sep).join('/');

function stamp(now) {
	return `${now().toISOString().slice(0, 19)}Z`;
}

function latestCounter(text, counter) {
	const matches = [...text.matchAll(new RegExp(`^${counter} (\\d+)\\s*$`, 'gm'))];
	return matches.length === 0 ? 0 : Number(matches.at(-1)[1]);
}

function registeredIds(text) {
	return [...text.matchAll(/^(?:decision|followup|doubt) ([dfq]\d+)\s*$/gm)].map((match) => match[1]);
}

function closedIds(text) {
	return [...text.matchAll(/^close ([dfq]\d+) \S+\s*$/gm)].map((match) => match[1]);
}

function openDoubts(text) {
	const closed = closedIds(text);
	return [...text.matchAll(/^doubt (q\d+)\s*$/gm)].map((match) => match[1]).filter((id) => !closed.includes(id));
}

export function endRule(metricsText, reason) {
	if (!END_REASONS.includes(reason)) return `end reason "${reason}" is not one of ${END_REASONS.join('|')}`;
	if (ROUND_END.test(metricsText)) {
		const doubts = openDoubts(metricsText).length;
		if (reason === 'approved' && doubts > 0) return `end approved with ${doubts} open Doubts: write end=needs-decision`;
		return null;
	}
	if (reason !== 'early') return `end ${reason} needs a "round N first|fix end" line in metrics_none.md: run the review panel first`;
	if (!/^implement start /m.test(metricsText) || /^failed /m.test(metricsText)) return null;
	if (latestCounter(metricsText, 'verificationFailures') >= EARLY_FAILURES_MIN) return null;
	return 'end early after implement start needs verificationFailures of 2 or a "round N first|fix end" line in metrics_none.md';
}

export function checkEnd(metricsText) {
	const endLines = metricsText.split('\n').filter((line) => line.startsWith('end '));
	if (endLines.length === 0) return null;
	return endRule(metricsText, endLines.at(-1).split(' ')[1]?.trim());
}

function headSha(cwd) {
	const result = spawnSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' });
	const sha = result.status === 0 ? result.stdout.trim() : '';
	return sha === '' ? null : sha;
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: pre-existing: removed by the refactor issue
function opLines(op, text, { now, cwd }) {
	if (op === 'ci-handback') return [`ci handback ${stamp(now)}`];
	const close = op.match(/^close:(\w+):(\w+)$/);
	if (close) {
		const [, id, reason] = close;
		if (!registeredIds(text).includes(id)) throw new Refusal(`unknown id "${id}" in op "${op}"`);
		if (closedIds(text).includes(id)) throw new Refusal(`id "${id}" in op "${op}" is already closed`);
		if (!CLOSE_REASONS[id[0]]?.includes(reason)) throw new Refusal(`reason "${reason}" in op "${op}" is not allowed for ${id}`);
		return [`close ${id} ${reason}`];
	}
	const launch = op.match(/^launch:([\w-]+):(\d+)$/);
	if (launch) return [`launch ${launch[1]} ${launch[2]}`];
	const acceptance = op.match(/^accept:([\w-]+)$/);
	if (acceptance) return [`accept ${acceptance[1]}`];
	const failure = op.match(/^failed:([\w-]+)$/);
	if (failure) return [`failed ${failure[1]}`];
	const batch = op.match(/^batch:([\w-]*)$/);
	if (batch) {
		if (!BATCH_PHASES.includes(batch[1])) throw new Refusal(`unknown batch phase "${batch[1]}" in op "${op}"`);
		const sha = headSha(cwd);
		if (sha === null) throw new Refusal(`op "${op}" needs a commit: HEAD cannot be read`);
		if ([...text.matchAll(/^batch \S+ (\S+)\s*$/gm)].some((match) => match[1] === sha))
			throw new Refusal(`commit ${sha} in op "${op}" is already recorded`);
		return [`batch ${batch[1]} ${sha}`];
	}
	const phase = op.match(/^(\w+):(start|end)$/);
	if (phase) {
		if (!PHASES.includes(phase[1])) throw new Refusal(`unknown phase "${phase[1]}" in op "${op}"`);
		return [`${phase[1]} ${phase[2]} ${stamp(now)}`];
	}
	const round = op.match(/^round:(\d+):(\w+):start$/);
	if (round) {
		if (round[2] !== 'first' && round[2] !== 'fix') throw new Refusal(`unknown round kind "${round[2]}" in op "${op}"`);
		return [`round ${round[1]} ${round[2]} start ${stamp(now)}`];
	}
	const increment = op.match(/^(\w+)\+1$/);
	if (increment) {
		if (!COUNTERS.includes(increment[1])) throw new Refusal(`unknown counter "${increment[1]}" in op "${op}"`);
		return [`${increment[1]} ${latestCounter(text, increment[1]) + 1}`];
	}
	const assignment = op.match(/^(\w+)=(.*)$/);
	if (assignment) {
		const [, key, value] = assignment;
		if (COUNTERS.includes(key)) {
			if (!/^\d+$/.test(value)) throw new Refusal(`counter value "${value}" in op "${op}" is not an integer`);
			return [`${key} ${Number(value)}`];
		}
		if (key === 'end') {
			const reason = endRule(text, value) ?? (value === 'approved' ? verificationRule(text, cwd) : null);
			if (reason) throw new Refusal(reason);
			return [`end ${value}`];
		}
	}
	throw new Refusal(`unknown op "${op}"`);
}

export function applyOps(metricsText, ops, { now, cwd }) {
	let text = metricsText;
	const added = [];
	for (const op of ops) {
		for (const line of opLines(op, text, { now, cwd })) {
			added.push(line);
			text = `${text}${text === '' || text.endsWith('\n') ? '' : '\n'}${line}\n`;
		}
	}
	return added;
}

function currentBranch(cwd) {
	const result = spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd, encoding: 'utf8' });
	const branch = result.status === 0 ? result.stdout.trim() : '';
	return branch === '' ? null : branch;
}

export function checkRun(metricsText, branch) {
	const recorded = metricsText.match(/^branch (.+)$/m)?.[1].trim();
	if (recorded === undefined || branch === null || recorded === branch) return null;
	return `.agent-runs/metrics_none.md belongs to branch ${recorded}, not to ${branch}`;
}

export function init(args, { cwd, now }) {
	const resume = args.includes('--resume');
	const noTokens = args.includes('--no-tokens');
	const values = { ...IDENTITY_FIXED };
	for (const arg of args.filter((item) => item !== '--no-tokens' && item !== '--resume')) {
		const separator = arg.indexOf('=');
		const key = separator === -1 ? '' : arg.slice(0, separator);
		if (!IDENTITY_KEYS.includes(key) || key in IDENTITY_FIXED) throw new Refusal(`unknown init argument "${arg}"`);
		values[key] = arg.slice(separator + 1);
	}
	const lines = IDENTITY_KEYS.filter((key) => values[key] !== undefined).map((key) => `${key} ${values[key]}`);
	const branch = currentBranch(cwd);
	if (branch !== null) lines.push(`branch ${branch}`);
	if (!resume) lines.push(`plan start ${stamp(now)}`);
	mkdirSync(join(cwd, '.agent-runs'), { recursive: true });
	if (!resume) {
		for (const file of readdirSync(join(cwd, '.agent-runs')).filter((name) => /^entry_.+\.md$/.test(name))) rmSync(join(cwd, '.agent-runs', file));
	}
	writeFileSync(metricsPath(cwd), `${lines.join('\n')}\n`);
	if (!noTokens && !resume) writeFileSync(join(cwd, '.agent-runs', 'tokens.md'), '');
}

function readMetrics(cwd) {
	return existsSync(metricsPath(cwd)) ? readFileSync(metricsPath(cwd), 'utf8') : '';
}

function readBinding(cwd) {
	try {
		return JSON.parse(readFileSync(join(cwd, '.agent-factory', 'binding.json'), 'utf8'));
	} catch {
		return {};
	}
}

function git(cwd, args, env = process.env) {
	return spawnSync('git', args, { cwd, env, encoding: 'utf8' });
}

function worktreeTree(cwd) {
	const directory = mkdtempSync(join(tmpdir(), 'run-state-index-'));
	try {
		const index = join(directory, 'index');
		const source = git(cwd, ['rev-parse', '--git-path', 'index']);
		if (source.status === 0 && existsSync(resolve(cwd, source.stdout.trim()))) copyFileSync(resolve(cwd, source.stdout.trim()), index);
		const env = { ...process.env, GIT_INDEX_FILE: index };
		const added = git(cwd, ['add', '-A'], env);
		const pruned = added.status === 0 ? git(cwd, ['rm', '-r', '-q', '--cached', '--ignore-unmatch', '--', '.agent-runs'], env) : added;
		const written = pruned.status === 0 ? git(cwd, ['write-tree'], env) : pruned;
		if (written.status !== 0) throw new Refusal(`cannot compute the tree of the worktree: ${written.stderr.trim()}`);
		return written.stdout.trim();
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
}

function appendMetrics(cwd, line) {
	const text = readMetrics(cwd);
	appendFileSync(metricsPath(cwd), `${text === '' || text.endsWith('\n') ? '' : '\n'}${line}\n`);
}

export function verify(args, { cwd }) {
	const [kind] = args;
	const separator = args.indexOf('--');
	if ((kind !== 'gate' && kind !== 'final') || separator !== 1 || separator === args.length - 1) {
		throw new Refusal('verify needs <gate|final> -- <command>');
	}
	const command = joinArgv(args.slice(separator + 1));
	if (!matchesTemplate(command, declaredTemplates(readBinding(cwd), kind))) {
		throw new Refusal(`"${command}" matches no ${kind === 'final' ? 'test kind run' : 'environment or test kind check'} the project declares`);
	}
	const ran = spawnSync('bash', ['-c', command], { cwd, stdio: 'inherit' });
	const code = ran.status ?? 1;
	if (!existsSync(metricsPath(cwd))) return { code, stdout: '', stderr: '' };
	appendMetrics(cwd, `verify ${kind} ${code === 0 ? 'PASS' : 'FAIL'} ${worktreeTree(cwd)} ${command}`);
	return { code, stdout: '', stderr: '' };
}

function changedSinceHarnessVersion(cwd, version) {
	const diff = git(cwd, ['diff', '--name-only', version]);
	if (diff.status !== 0) throw new Refusal(`cannot read the changes since harnessVersion ${version}: ${diff.stderr.trim()}`);
	const untracked = git(cwd, ['ls-files', '--others', '--exclude-standard']);
	return [...diff.stdout.split('\n'), ...untracked.stdout.split('\n').filter((name) => !name.startsWith('.agent-runs/'))].filter(Boolean);
}

export function verifyAccept(args, { cwd }) {
	const [command, file] = args;
	if (args.length !== 2 || command === '' || file === '') throw new Refusal('verify-accept needs "<command>" <file>');
	if (!existsSync(metricsPath(cwd))) throw new Refusal('.agent-runs/metrics_none.md is missing: run init first');
	const version = readMetrics(cwd).match(/^harnessVersion (\S+)\s*$/m)?.[1];
	if (version === undefined) throw new Refusal('the metrics file has no harnessVersion line: cannot tell whether the file belongs to the block');
	const root = realpathSync(cwd);
	const target = repositoryPath(root, file);
	if (target === '' || target === '..' || target.startsWith('../') || isAbsolute(target)) {
		throw new Refusal(`${file} is outside the repository: only a file of the repository can be accepted`);
	}
	if (changedSinceHarnessVersion(cwd, version).includes(target)) {
		throw new Refusal(`${file} changed since harnessVersion ${version}, so it belongs to the block: fix the failure instead of accepting it`);
	}
	appendMetrics(cwd, `verify accept ${worktreeTree(cwd)} ${command} ${file}`);
	return { code: 0, stdout: '', stderr: '' };
}

function verificationRule(text, cwd) {
	const tree = worktreeTree(cwd);
	const state = new Map();
	for (const line of text.split('\n')) {
		const gate = line.match(/^verify gate (PASS|FAIL) (\S+) (.+)$/);
		if (gate !== null && gate[2] === tree) {
			state.set(gate[3], gate[1]);
			continue;
		}
		const accept = line.match(/^verify accept (\S+) (.+) \S+$/);
		if (accept !== null && accept[1] === tree && state.get(accept[2]) === 'FAIL') state.set(accept[2], 'ACCEPTED');
	}
	if (state.size === 0)
		return 'end approved needs a verified green: no gate verification ran on the current code, run step 7.5 through run-state verify gate';
	const red = [...state].find(([, status]) => status === 'FAIL');
	return red === undefined ? null : `end approved needs a verified green: the latest gate verification of "${red[0]}" failed on the current code`;
}

function runFile(cwd, path, label) {
	const file = repositoryPath(cwd, path);
	if (!file.startsWith('.agent-runs/') || !file.endsWith('.md') || !existsSync(join(cwd, file))) {
		throw new Refusal(`${label} "${path}" is not an existing .md file under .agent-runs/`);
	}
	return file;
}

export function reply(args, { cwd }) {
	const [path, word, flag, record] = args;
	const recorded = args.length === 4 && flag === '--record';
	if (args.length !== 2 && !recorded) throw new Refusal('reply needs <report path> <word> [--record <record file>]');
	if (!REPLY_WORDS.includes(word)) throw new Refusal(`reply word "${word}" is not one of ${REPLY_WORDS.join('|')}`);
	const report = runFile(cwd, path, 'report');
	const recordFile = recorded ? runFile(cwd, record, 'record') : null;
	const lines = readFileSync(join(cwd, report), 'utf8').split('\n');
	lines.splice(0, lines[0].startsWith('Status: ') ? 1 : 0, `Status: ${word}`);
	writeFileSync(join(cwd, report), lines.join('\n'));
	if (recordFile !== null) {
		const text = readFileSync(join(cwd, recordFile), 'utf8');
		appendFileSync(join(cwd, recordFile), `${text === '' || text.endsWith('\n') ? '' : '\n'}reply ${report} ${word}\n`);
	}
	return { code: 0, stdout: '', stderr: '' };
}

export function entry(args, { cwd, input }) {
	const [kind] = args;
	if (args.length !== 1 || !Object.hasOwn(ENTRY_PREFIXES, kind) || !input?.trim()) {
		throw new Refusal('entry needs <decision|followup|doubt> and the text on stdin');
	}
	const prefix = ENTRY_PREFIXES[kind];
	mkdirSync(join(cwd, '.agent-runs'), { recursive: true });
	const files = readdirSync(join(cwd, '.agent-runs')).map((name) => name.match(/^entry_(.+)\.md$/)?.[1]);
	const numbers = [...registeredIds(readMetrics(cwd)), ...files]
		.filter((id) => id?.startsWith(prefix) && /^\d+$/.test(id.slice(1)))
		.map((id) => Number(id.slice(1)));
	const id = `${prefix}${Math.max(0, ...numbers) + 1}`;
	writeFileSync(entryPath(cwd, id), `${input.replace(/\n+$/, '')}\n`);
	appendMetrics(cwd, `${kind} ${id}`);
	return { code: 0, stdout: `${id}\n`, stderr: '' };
}

function unrecordedReply(cwd, launchName, report, word) {
	const launch = readFileSync(join(cwd, '.agent-runs', `launch_${launchName}.md`), 'utf8');
	const declared = launch.match(/^Reply: .* reply (\S+) <word> --record (\S+)$/m);
	if (declared?.[1] !== report) return null;
	const record = declared[2];
	const lines = existsSync(join(cwd, record)) ? readFileSync(join(cwd, record), 'utf8').split('\n') : [];
	const launched = lines.findLastIndex((line) => line.startsWith(`launch ${launchName} `));
	if (lines.slice(launched + 1).includes(`reply ${report} ${word}`)) return null;
	return `${record} holds no \`reply ${report} ${word}\` after the last launch of ${launchName}: run the \`Reply:\` command of .agent-runs/launch_${launchName}.md`;
}

export function checkReply(args, { cwd }) {
	const [path, word] = args;
	if (args.length !== 2) throw new Refusal('check-reply needs <report path> <word>');
	const report = repositoryPath(cwd, path);
	const directory = join(cwd, '.agent-runs');
	const names = existsSync(directory) ? readdirSync(directory).map((name) => name.match(/^launch_(.+)\.md$/)?.[1]) : [];
	const reasons = names.filter(Boolean).map((name) => unrecordedReply(cwd, name, report, word));
	const reason = reasons.find(Boolean);
	return reason ? { code: 2, stdout: '', stderr: `${reason}\n` } : { code: 0, stdout: '', stderr: '' };
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: pre-existing: removed by the refactor issue
export function main(argv, { cwd, now, input }) {
	const result = (code, stderr = '') => ({ code, stdout: '', stderr: stderr && `${stderr}\n` });
	try {
		if (argv.length === 0) throw new Refusal('no op given');
		if (argv[0] === 'init') {
			init(argv.slice(1), { cwd, now });
			return { ...result(0), stdout: 'wrote .agent-runs/metrics_none.md\n' };
		}
		if (argv[0] === 'check-run') {
			if (!existsSync(metricsPath(cwd))) return result(2, '.agent-runs/metrics_none.md is missing');
			const reason = checkRun(readMetrics(cwd), currentBranch(cwd));
			return reason ? result(2, reason) : result(0);
		}
		if (argv[0] === 'check-end') {
			const reason = checkEnd(readMetrics(cwd));
			return reason ? result(2, reason) : result(0);
		}
		if (argv[0] === 'reply') return reply(argv.slice(1), { cwd });
		if (argv[0] === 'entry') return entry(argv.slice(1), { cwd, input });
		if (argv[0] === 'check-reply') return checkReply(argv.slice(1), { cwd });
		if (argv[0] === 'verify') return verify(argv.slice(1), { cwd });
		if (argv[0] === 'verify-accept') return verifyAccept(argv.slice(1), { cwd });
		const text = readMetrics(cwd);
		const added = applyOps(text, argv, { now, cwd });
		mkdirSync(join(cwd, '.agent-runs'), { recursive: true });
		appendFileSync(metricsPath(cwd), `${text === '' || text.endsWith('\n') ? '' : '\n'}${added.join('\n')}\n`);
		return result(0);
	} catch (error) {
		if (error instanceof Refusal) return result(1, error.message);
		throw error;
	}
}
