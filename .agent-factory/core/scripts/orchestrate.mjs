// biome-ignore lint/style/noExcessiveLinesPerFile: pre-existing: removed by the refactor issue
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { repositoryRoot } from '../hooks/lib/project-root.mjs';
import { checkRun, REPLY_WORDS, main as runState } from './lib/run-state-ops.mjs';
import { HARNESS_ENVIRONMENT_ID, HARNESS_ENVIRONMENT_PATHS, harnessCommandWithoutTest, loadProjectBinding } from './project-binding.mjs';

const RUNS = '.agent-runs';
const PLAN = `${RUNS}/plan_none.md`;
const METRICS = `${RUNS}/metrics_none.md`;
const SUMMARY = `${RUNS}/summary_none.md`;
const RESULT = `${RUNS}/result_none.md`;
const COMMIT_MUTEX = `${RUNS}/commit.lock`;
const MUTEX_TIMEOUT_MS = 30_000;
const MUTEX_RETRY_MS = 200;
const ENGINE = 'node .agent-factory/bin/orchestrate.mjs';
const RISKS = ['normal', 'high'];
const REJECTED = 'The previous report was rejected: ';
const HARNESS_TESTS = '**/*.test.mjs';
const PLAN_BLOCK = /^```json plan\n([\s\S]*?)\n```/m;
const BLAST_HEADING = '## Location knowledge (step 7.8)';
const ARTBOARDS_PER_GROUP = 6;
const SIGNATURE = /^([+-])\s*export\s+(?:default\s+)?(?:async\s+)?(?:function\*?|class|const|let|var|interface|type|enum)\s+([\w$]+)/;

class Refusal extends Error {}

class Halt {
	constructor(block) {
		this.block = block;
	}
}

class Stop {
	constructor(reason, end, fragments = [], failed = null) {
		this.reason = reason;
		this.end = end;
		this.fragments = fragments;
		this.failed = failed;
	}
}

const unique = (items) => [...new Set(items)];
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function read(run, path) {
	const file = join(run.cwd, path);
	return existsSync(file) ? readFileSync(file, 'utf8') : '';
}

function has(run, path) {
	return existsSync(join(run.cwd, path));
}

function write(run, path, text) {
	mkdirSync(dirname(join(run.cwd, path)), { recursive: true });
	writeFileSync(join(run.cwd, path), text);
}

function remove(run, path) {
	rmSync(join(run.cwd, path), { recursive: true, force: true });
}

function runFiles(run, pattern) {
	const directory = join(run.cwd, RUNS);
	return existsSync(directory)
		? readdirSync(directory)
				.filter((name) => pattern.test(name))
				.sort()
				.map((name) => `${RUNS}/${name}`)
		: [];
}

function git(run, ...args) {
	return spawnSync('git', args, { cwd: run.cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
}

function gitText(run, ...args) {
	const result = git(run, ...args);
	return result.status === 0 ? result.stdout.trim() : '';
}

function tool(run, names, args) {
	const script = names.map((name) => fileURLToPath(new URL(name, import.meta.url))).find((file) => existsSync(file));
	if (script === undefined) return { status: 1, stdout: '', stderr: `${names[0]} not found` };
	return spawnSync(process.execPath, [script, ...args], { cwd: run.cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
}

const metrics = (run) => read(run, METRICS);

function ops(run, ...names) {
	const result = runState(names, { cwd: run.cwd, now: run.now });
	if (result.code !== 0) throw new Refusal(`run-state ${names.join(' ')}: ${result.stderr.trim()}`);
}

function once(run, pattern, ...names) {
	if (!pattern.test(metrics(run))) ops(run, ...names);
}

const accepted = (run, name) => metrics(run).split('\n').includes(`accept ${name}`);

function accept(run, name) {
	if (!accepted(run, name)) ops(run, `accept:${name}`);
}

function environmentsOf(binding) {
	const harness = binding.harness === undefined ? [] : [{ id: HARNESS_ENVIRONMENT_ID, paths: HARNESS_ENVIRONMENT_PATHS }];
	return [...binding.environments, ...harness];
}

const environment = (run, id) => environmentsOf(run.binding).find((entry) => entry.id === id);

const isRoot = (path) => ['.', './'].includes(posix.normalize(path));

const isUnder = (path, file) => file === path || file.startsWith(path.endsWith('/') ? path : `${path}/`);

const isInRepository = (file) => !file.startsWith('/') && !file.startsWith('../');

const inPaths = (entry, file) => entry.paths.some((path) => (isRoot(path) ? isInRepository(file) : isUnder(path, file)));

const claims = (entry, file) => entry.paths.some((path) => !isRoot(path) && isUnder(path, file));

function owns(run, ids, file) {
	const claimed = environmentsOf(run.binding).some((entry) => claims(entry, file));
	return ids.map((id) => environment(run, id)).some((owner) => claims(owner, file) || (!claimed && inPaths(owner, file)));
}

const pathsOverlap = (first, second) =>
	first.paths.some((left) =>
		second.paths.some((right) => (isRoot(left) || isRoot(right) ? isRoot(left) && isRoot(right) : isUnder(left, right) || isUnder(right, left))),
	);

function environmentOfFile(run, file) {
	const all = environmentsOf(run.binding);
	const narrower = all.find((entry) => claims(entry, file));
	return (narrower ?? all.find((entry) => inPaths(entry, file)))?.id;
}

function outsideRuns(files) {
	return unique(files.filter((file) => file !== '' && !file.startsWith(`${RUNS}/`)));
}

const range = (run, base) => (run.head ? `${base} ${run.head}` : base);

function changedSince(run, base) {
	if (run.head) return outsideRuns(gitText(run, 'diff', '--name-only', base, run.head).split('\n'));
	const tracked = gitText(run, 'diff', '--name-only', base).split('\n');
	const untracked = gitText(run, 'ls-files', '--others', '--exclude-standard').split('\n');
	return outsideRuns([...tracked, ...untracked]);
}

function blockStart(run) {
	const base = run.binding.ci.base_branch ?? 'main';
	return (
		gitText(run, 'merge-base', `origin/${base}`, 'HEAD') ||
		metrics(run).match(/^harnessVersion (\S+)/m)?.[1] ||
		gitText(run, 'rev-list', '--max-parents=0', 'HEAD')
	);
}

const designIndex = (change) => `${RUNS}/design_${change}/index.md`;

function boardCount(run, change) {
	return read(run, designIndex(change))
		.split('\n')
		.filter((line) => /\.png\b/.test(line)).length;
}

function checkDesign(run, plan, refuse) {
	const envs = plan.entries.flatMap((entry) => entry.envs);
	const unsaid = envs.find((env) => environment(run, env.env)?.ui !== undefined && typeof env.ui !== 'boolean');
	if (unsaid) refuse(`ui of environment "${unsaid.env}" is not true or false`);
	if (envs.some((env) => env.ui === true) && boardCount(run, run.change) === 0)
		throw new Refusal(
			`${PLAN}: it says there is a design, but ${designIndex(run.change)} names no .png: build the design pack as steps/design.md says`,
		);
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: pre-existing: removed by the refactor issue
function readPlan(run) {
	const refuse = (cause) => {
		throw new Refusal(`${PLAN}: ${cause}; fix the json plan block of that file`);
	};
	const block = read(run, PLAN).replace(/\r/g, '').match(PLAN_BLOCK)?.[1];
	if (block === undefined) refuse('no ```json plan block');
	let plan;
	try {
		plan = JSON.parse(block);
	} catch (error) {
		refuse(`the plan block is not valid JSON (${error.message})`);
	}
	const known = environmentsOf(run.binding).map((entry) => entry.id);
	if (!Array.isArray(plan?.entries) || plan.entries.length === 0) refuse('the plan has no entry');
	for (const id of plan.environments ?? []) if (!known.includes(id)) refuse(`unknown environment "${id}"`);
	for (const entry of plan.entries) {
		for (const key of ['id', 'type', 'scope', 'summary']) if (!entry[key]) refuse(`an entry has no ${key}`);
		if (!Array.isArray(entry.envs) || entry.envs.length === 0) refuse(`entry ${entry.id} has no env`);
		for (const env of entry.envs) {
			if (!known.includes(env.env)) refuse(`unknown environment "${env.env}" in entry ${entry.id}`);
			for (const batch of env.green ?? []) {
				if (!Array.isArray(batch.tasks) || batch.tasks.length === 0) refuse(`a green batch of entry ${entry.id} has no task`);
				if (!RISKS.includes(batch.risk)) refuse(`risk "${batch.risk}" of entry ${entry.id} is not one of ${RISKS.join('|')}`);
			}
		}
	}
	checkDesign(run, plan, refuse);
	return plan;
}

function fragment(run, name) {
	const file = resolve(run.cwd, run.modes, 'orchestrator', 'steps', `${name}.md`);
	if (!existsSync(file)) throw new Refusal(`step fragment ${file} is missing: run next with --modes <dir>`);
	return readFileSync(file, 'utf8').replace(/\s+$/, '');
}

function template(run, name, values) {
	const file = resolve(run.cwd, run.modes, 'orchestrator', 'launch', `${name}.md`);
	if (!existsSync(file)) throw new Refusal(`launch template ${file} is missing: run next with --modes <dir>`);
	return Object.entries(values).reduce((text, [key, value]) => text.split(`<<${key}>>`).join(value), readFileSync(file, 'utf8'));
}

function thenLine(run) {
	return `Then: ${ENGINE} next --modes ${run.modes}${run.noPr ? ' --no-pr' : ''}`;
}

function block(run, { id, title, fragments = [], notes = [], launches = [], commands = [], last = false }) {
	return [
		`Step: ${id} — ${title}`,
		...fragments.map((name) => fragment(run, name)),
		...notes,
		...launches.map((launch) => `Launch: ${launch.role} ${launch.file}   (all in one message; the agent's prompt is \`Prompt: ${launch.file}\`)`),
		...unique([...run.pushes, ...commands]).map((command) => `Run: ${command}`),
		...(last ? [] : [run.follow ?? thenLine(run)]),
	].join('\n');
}

const halt = (run, step) => {
	throw new Halt(block(run, step));
};

const launchFile = (name) => `${RUNS}/launch_${name}.md`;

function record(run) {
	return run.recordFile === undefined ? metrics(run) : read(run, run.recordFile);
}

const resumed = (run) => !/^plan start /m.test(metrics(run));

function adoptResumedReport(run, name, report) {
	if (run.recordFile !== undefined || !resumed(run) || attempts(run, name) > 0) return;
	const word = read(run, report)
		.split('\n')[0]
		.match(/^Status: (\S+)\s*$/)?.[1];
	if (!REPLY_WORDS.includes(word)) return;
	recordLaunch(run, name, 1);
	ops(run, 'reply', report, word, '--record', METRICS);
}

function replyOf(run, name, report) {
	const lines = record(run).split('\n');
	const launched = lines.findLastIndex((line) => line.startsWith(`launch ${name} `));
	if (launched === -1) return undefined;
	const prefix = `reply ${report} `;
	return lines
		.slice(launched + 1)
		.findLast((line) => line.startsWith(prefix))
		?.slice(prefix.length);
}

function status(run, name, report) {
	adoptResumedReport(run, name, report);
	if (!has(run, report)) return 'absent';
	const word = replyOf(run, name, report);
	return word === 'done' || word === 'blocked' ? word : 'absent';
}

const modifiedAt = (run, path) => statSync(join(run.cwd, path), { throwIfNoEntry: false })?.mtimeMs ?? 0;

const spent = (run, { name, report }) => replyOf(run, name, report) !== undefined || modifiedAt(run, report) > modifiedAt(run, launchFile(name));

function attempts(run, name) {
	const lines = record(run).matchAll(new RegExp(`^launch ${name} (\\d+)$`, 'gm'));
	return Math.max(0, ...[...lines].map((match) => Number(match[1])));
}

function recordLaunch(run, name, attempt) {
	if (run.recordFile === undefined) return ops(run, `launch:${name}:${attempt}`);
	mkdirSync(dirname(join(run.cwd, run.recordFile)), { recursive: true });
	appendFileSync(join(run.cwd, run.recordFile), `launch ${name} ${attempt}\n`);
}

function failedAgain(launch) {
	return new Stop(`sub-agent failed again: ${launch.name} left no report after one relaunch`, 'early', [], launch.name);
}

function recordFailure(run, stop) {
	if (stop.failed && run.recordFile === undefined) once(run, new RegExp(`^failed ${stop.failed}$`, 'm'), `failed:${stop.failed}`);
}

function withKeptRejection(run, name, text) {
	const written = text.split('\n');
	const kept = read(run, launchFile(name))
		.split('\n')
		.find((line) => line.startsWith(REJECTED) && !written.includes(line));
	return kept === undefined ? text : `${text}\n${kept}`;
}

function prepare(run, launch) {
	const last = attempts(run, launch.name);
	const repeated = last > 0 && !spent(run, launch);
	const text = launch.text().replace(/\n+$/, '');
	if (last === 0) {
		remove(run, launch.report);
		for (const path of launch.stale ?? []) remove(run, path);
	}
	const reply = `Reply: node .agent-factory/bin/run-state.mjs reply ${launch.report} <word> --record ${run.recordFile ?? METRICS}`;
	write(run, launchFile(launch.name), `${repeated ? withKeptRejection(run, launch.name, text) : text}\n${reply}\n`);
	if (!repeated) recordLaunch(run, launch.name, last + 1);
	return { role: launch.role, file: launchFile(launch.name), name: launch.name };
}

function launchMissing(run, step, launches, extra = {}) {
	const missing = launches.filter((launch) => {
		const state = status(run, launch.name, launch.report);
		if (state === 'blocked' && attempts(run, launch.name) < 2) remove(run, launch.report);
		if (state === 'blocked' && attempts(run, launch.name) >= 2) throw failedAgain(launch);
		return status(run, launch.name, launch.report) === 'absent';
	});
	if (missing.length === 0) return;
	const exhausted = missing.find((launch) => attempts(run, launch.name) >= 2 && spent(run, launch));
	if (exhausted) throw failedAgain(exhausted);
	halt(run, { ...step, ...extra, launches: missing.map((launch) => prepare(run, launch)) });
}

const sectionOf = (text, heading) => text.split(new RegExp(`^### ${heading}\\s*$`, 'm'))[1]?.split(/^##/m)[0] ?? '';

const reportSection = (run, path, heading) => sectionOf(read(run, path), heading);

const issuesOf = (run, path) =>
	reportSection(run, path, 'Issues')
		.split('\n')
		.map((line) => line.replace(/^\s*-\s*/, '').trim())
		.filter((line) => line !== '' && !/^None\b/.test(line));

const owedIn = (run, path) => issuesOf(run, path).filter((line) => /Needs UI evidence: |Criterion C\d+ uncovered/.test(line));

function linesWith(run, paths, marker) {
	return paths.flatMap((path) =>
		read(run, path)
			.split('\n')
			.filter((line) => line.includes(marker) && !/:\s*None\b/.test(line))
			.map((line) => line.replace(/^\s*-\s*/, '').trim()),
	);
}

function register(run, kind, text) {
	const prefix = { decision: 'd', followup: 'f', doubt: 'q' }[kind];
	const files = runFiles(run, new RegExp(`^entry_${prefix}\\d+\\.md$`));
	if (files.some((file) => read(run, file).trim() === text)) return;
	const result = runState(['entry', kind], { cwd: run.cwd, now: run.now, input: text });
	if (result.code !== 0) throw new Refusal(`run-state entry ${kind}: ${result.stderr.trim()}`);
}

function openDoubts(run) {
	const closed = [...metrics(run).matchAll(/^close (q\d+) /gm)].map((match) => match[1]);
	return [...metrics(run).matchAll(/^doubt (q\d+)$/gm)].map((match) => match[1]).filter((id) => !closed.includes(id));
}

function withMutex(run, action) {
	const mutex = join(run.cwd, COMMIT_MUTEX);
	mkdirSync(dirname(mutex), { recursive: true });
	const deadline = Date.now() + MUTEX_TIMEOUT_MS;
	for (;;) {
		try {
			mkdirSync(mutex);
			break;
		} catch (error) {
			if (error.code !== 'EEXIST') throw error;
			if (Date.now() > deadline) throw new Refusal(`${COMMIT_MUTEX} is still held after 30 s: remove it when no commit is running`);
			sleep(MUTEX_RETRY_MS);
		}
	}
	try {
		return action();
	} finally {
		rmSync(mutex, { recursive: true, force: true });
	}
}

const TRAILER = 'Agent-Environment';

function commitPaths(run, paths, message, env) {
	const known = paths.filter((path) => has(run, path) || gitText(run, 'ls-files', '--', path) !== '');
	if (known.length === 0) return { sha: null };
	const added = git(run, 'add', '--', ...known);
	if (added.status !== 0) return { error: added.stderr.trim() };
	if (git(run, 'diff', '--cached', '--quiet').status === 0) return { sha: null };
	const committed = git(run, 'commit', '-m', message, '-m', `${TRAILER}: ${env}`);
	if (committed.status !== 0) {
		git(run, 'reset', '--quiet', '--', ...known);
		return { error: `${committed.stdout}${committed.stderr}`.trim() };
	}
	return { sha: gitText(run, 'rev-parse', 'HEAD') };
}

const subject = (entry, batch) => `${entry.type}(${entry.scope}): ${entry.summary} — ${batch} (${entry.id})`;

function dirtyFiles(run, envs, held) {
	const status = git(run, 'status', '--porcelain', '-z', '--no-renames', '--untracked-files=all').stdout;
	return outsideRuns(status.split('\0').map((line) => line.slice(3))).filter((file) => owns(run, envs, file) || !owns(run, held, file));
}

function launchCommits(run, env, messages) {
	const log = gitText(
		run,
		...['-c', 'core.quotePath=false', 'log', '--no-renames', '--diff-merges=first-parent', '--name-only'],
		`--format=%x01%s%x02%(trailers:key=${TRAILER},valueonly,separator=%x2C)`,
		`${blockStart(run)}..HEAD`,
	);
	const wanted = messages.map((message) => `${message}\x02${env}`);
	return log
		.split('\x01')
		.map((commit) => commit.split('\n'))
		.filter(([identity]) => wanted.includes(identity))
		.map(([, ...files]) => files);
}

function registerCrossing(run, { env, envs, entry, batch }, files) {
	const foreign = files.filter((file) => environmentOfFile(run, file) !== undefined && !owns(run, envs, file));
	if (foreign.length > 0) register(run, 'decision', `${subject(entry, batch)} [${env}] holds files of another environment: ${foreign.join(', ')}`);
}

function commitPoint(run, { env, envs, held, entry, batch, phase, name }) {
	if (resumed(run) && launchCommits(run, env, [subject(entry, batch)]).length > 0) return;
	const files = dirtyFiles(run, envs, held);
	const result = withMutex(run, () => {
		const committed = commitPaths(run, files, subject(entry, batch), env);
		if (committed.sha) ops(run, `batch:${phase}`);
		return committed;
	});
	if (result.error)
		halt(run, {
			id: 'commit-rejected',
			title: `the commit of ${name} was rejected: continue its developer with the hook output, then run next`,
			fragments: ['decide-developer'],
			notes: [result.error],
		});
	if (result.sha === null) return;
	registerCrossing(run, { env, envs, entry, batch }, files);
	if (!run.noPr) run.pushes.push(`git push -u origin ${gitText(run, 'rev-parse', '--abbrev-ref', 'HEAD')}`);
}

function answersOf(run, names) {
	return names.map((name) => read(run, `${RUNS}/answer_${name}.md`).trim()).filter(Boolean);
}

function upholdDisputes(run, answer, env) {
	const lock = `${RUNS}/red-lock_${env}.md`;
	const upheld = [...answer.matchAll(/^Upheld: (\S+)/gm)].map((match) => match[1]);
	if (upheld.length === 0 || !has(run, lock)) return;
	const kept = read(run, lock)
		.split('\n')
		.filter((line) => line.trim() !== '' && !upheld.includes(line.trim()));
	write(run, lock, kept.map((line) => `${line}\n`).join(''));
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: pre-existing: removed by the refactor issue
function developer(run, slot) {
	const names = [];
	const reports = [];
	let owed = [];
	for (let turn = 1; ; turn += 1) {
		const name = turn === 1 ? slot.name : `${slot.name}-r${turn}`;
		const report = `${RUNS}/dev_none_${slot.stem}${turn === 1 ? '' : `-r${turn}`}.md`;
		names.push(name);
		reports.push(report);
		const state = status(run, name, report);
		const answer = read(run, `${RUNS}/answer_${name}.md`);
		if (accepted(run, name)) return { name, reports, fresh: false };
		if (state === 'blocked' && answer !== '') {
			upholdDisputes(run, answer, slot.env);
			continue;
		}
		const answered = names.map((item) => read(run, `${RUNS}/answer_${item}.md`)).join('\n');
		const intent = state === 'absent' ? slot.intents.find((path) => has(run, path) && !answered.includes(path)) : undefined;
		const deviates = state === 'done' && answer === '' && linesWith(run, [report], 'Design deviation:').length > 0;
		if (state === 'blocked' || intent || deviates)
			halt(run, {
				id: 'decide-developer',
				title: `${name} needs a decision: read ${intent ?? report} and answer in ${RUNS}/answer_${name}.md`,
				fragments: ['decide-developer'],
			});
		if (state === 'done') {
			const items = owedIn(run, report);
			if (items.length === 0 || owed.length > 0) return { name, reports, fresh: true };
			owed = items;
			continue;
		}
		return {
			name,
			reports,
			launch: {
				role: 'developer',
				name,
				report,
				stale: [`${RUNS}/answer_${name}.md`, ...(turn === 1 ? slot.intents : [])],
				text: () => slot.text({ report, previous: reports, answers: answersOf(run, names), owed }),
			},
		};
	}
}

function turnsOf(run, slots) {
	const turns = [];
	for (const slot of slots) {
		const clashes = (other) => pathsOverlap(environment(run, slot.env), environment(run, other.env));
		const turn = turns.findLastIndex((others) => others.some(clashes)) + 1;
		turns[turn] = [...(turns[turn] ?? []), slot];
	}
	return turns;
}

function launchTogether(run, step, slots) {
	const results = slots.map((slot) => ({ slot, ...developer(run, slot) }));
	const waiting = results.filter((result) => result.launch);
	if (waiting.length > 0)
		launchMissing(
			run,
			step,
			waiting.map((result) => result.launch),
		);
	return results;
}

function developers(run, step, slots, acceptResult) {
	return turnsOf(run, slots).flatMap((turn) =>
		launchTogether(run, step, turn).flatMap((result, _, together) =>
			acceptResult({ ...result, others: together.filter((other) => other !== result) }),
		),
	);
}

const list = (title, items) => (items.length === 0 ? [] : [`${title}:`, ...items.map((item) => `- ${item}`)]);

function pointers(envs) {
	const skills = unique(envs.flatMap((env) => env.skills ?? []));
	const sections = unique(envs.flatMap((env) => env.docSections ?? []));
	return [
		'## Skills',
		...(skills.length === 0 ? ['None'] : skills.map((skill) => `- \`${skill}\``)),
		'Read the sections each line names (a line naming none: the whole SKILL.md); do not load the others.',
		`Doc sections: ${sections.join('; ') || 'those bearing on the files of the diff'}`,
	];
}

const planEnvs = (run, id) => (run.plan?.entries ?? []).flatMap((entry) => entry.envs.filter((env) => env.env === id));

function designReference(run, id) {
	return read(run, `${RUNS}/digest_none_${id}.md`).includes('## Design reference');
}

const digestOf = (run, id) => `${RUNS}/digest_${run.change}_${id}.md`;

const digested = (run, ids) => ids.filter((id) => id && has(run, digestOf(run, id)));

const owedList = (owed) => list('Owed items of your last report (the only work left)', owed);

function cycleSlot(run, entry, env) {
	const issue = run.plan.entries.length > 1 ? `_${entry.id}` : '';
	const suffix = entry.envs.length > 1 ? `_${env.env}` : '';
	const batches = env.green ?? [];
	const intents = batches.flatMap((batch, index) => (batch.risk === 'high' ? [`${RUNS}/intent_none${issue}_batch${index + 1}${suffix}.md`] : []));
	const name = `cycle${issue}${suffix}`;
	const needsClose = (env.close ?? []).length > 0 || (run.binding.tests.kinds ?? []).some((kind) => kind.environment === env.env);
	// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: pre-existing: removed by the refactor issue
	const text = ({ report, previous, answers, owed }) => {
		const done = previous.flatMap((path) => [...read(run, path).matchAll(/^- (?:green )?step (\d+)\b/gim)].map((match) => Number(match[1])));
		const step = Math.max(0, ...done) + 1;
		const redDone = has(run, `${RUNS}/red-lock_${env.env}.md`);
		let start = 'contract';
		if (env.exempt || redDone) start = step > batches.length ? 'close' : `green step ${step}`;
		if (owed.length > 0) start = 'close';
		if (!needsClose && owed.length === 0) register(run, 'decision', `Close skipped in ${env.env}: nothing to close`);
		return [
			template(run, 'cycle', { report, digest: digestOf(run, env.env), start }).trimEnd(),
			`Task: ${entry.id} — ${entry.title ?? entry.summary}; none — issue ${entry.id}, the tasks come from the issue description`,
			`Environment: ${env.env}`,
			...(env.exempt
				? ['Exempt entry: no contract, no red tests, no `red` op.']
				: [`Red op: ${ENGINE} red ${env.env} --contract <file>… --red <file>…`]),
			// biome-ignore lint/style/noNestedTernary: pre-existing: removed by the refactor issue
			...list('Red tasks', env.exempt ? [] : env.red?.length ? env.red : ['no red task named']),
			...list(
				'Green batches, in order',
				batches.map((batch, index) => {
					const intent = batch.risk === 'high' ? `; intent path ${RUNS}/intent_none${issue}_batch${index + 1}${suffix}.md` : '';
					return `step ${index + 1} (risk: ${batch.risk}${intent}): ${batch.tasks.join(' · ')}`;
				}),
			),
			// biome-ignore lint/style/noNestedTernary: pre-existing: removed by the refactor issue
			...list('Close tasks', needsClose ? (env.close?.length ? env.close : ['no close task named']) : []),
			...((env.ui || environment(run, env.env)?.ui) && designReference(run, env.env) ? ['UI batch'] : []),
			...list('Handover reports', redDone || answers.length + owed.length > 0 ? previous.filter((path) => has(run, path)) : []),
			...owedList(owed),
			...list('Reports of earlier entries (read their ### New symbols rows)', run.reports),
			...list('Decisions of the orchestrator', answers),
			...pointers([env]),
		].join('\n');
	};
	return { name, stem: `${issue ? `${entry.id}_` : ''}cycle${suffix}`, env: env.env, intents, text, entry, plan: env };
}

function acceptDeveloper(run, result, { entry, batch, phase }) {
	const { env, plan, owned = [env] } = result.slot;
	run.reports.push(...result.reports.filter((path) => has(run, path)));
	if (result.fresh) {
		const held = result.others.filter((other) => !accepted(run, other.name)).flatMap((other) => other.slot.owned ?? [other.slot.env]);
		commitPoint(run, { env, envs: owned, held, entry, batch, phase, name: result.name });
		if (plan) remove(run, `${RUNS}/red-lock_${env}.md`);
		accept(run, result.name);
	}
	const batches = plan ? ['red', batch] : [batch];
	const commits = launchCommits(
		run,
		env,
		batches.map((item) => subject(entry, item)),
	);
	if (run.afterApproval)
		run.afterPanel.push(...commits.map((paths) => `- \`${subject(entry, batch)}\` — ${outsideRuns(paths).join(', ')} (review line)`));
	const files = outsideRuns(commits.flat());
	run.files.push(...files);
	return files;
}

function implement(run) {
	for (const [index, entry] of run.plan.entries.entries()) {
		const slots = entry.envs.map((env) => cycleSlot(run, entry, env));
		const starting = slots.every((slot) => attempts(run, slot.name) === 0);
		if (index === 0 && starting) {
			once(run, /^plan end /m, 'plan:end');
			once(run, /^implement start /m, 'implement:start');
		}
		const step = {
			id: 'implement',
			title: `cycle of ${entry.id} (${entry.envs.map((env) => env.env).join(', ')})`,
			fragments: run.plan.entries.length > 1 && starting ? ['epic'] : [],
		};
		developers(run, step, slots, (result) => {
			const batch = result.slot.plan.exempt === true ? 'contract' : 'green';
			return acceptDeveloper(run, result, { entry, batch, phase: batch });
		});
	}
	once(run, /^implement end /m, 'implement:end', 'verify:start');
}

function commandRows(text, outcome) {
	const rows = new RegExp(`^\\| *\`?(.+?)\`? *\\| *${outcome}\\b`, 'gm');
	return [...sectionOf(text, 'Commands').matchAll(rows)].map((match) => match[1]);
}

const failedRows = (text) => commandRows(text, 'FAIL');

function soloFiles(text) {
	return [...text.matchAll(/^- `([^`]+)`[^\n]*?: *(pasa solo|falla también solo)/gm)].map((match) => ({
		file: match[1],
		alone: match[2] === 'pasa solo',
	}));
}

function presentFiles(run) {
	const files = unique(run.files);
	const present = files.filter((file) => has(run, file));
	return present.length === 0 && files.length > 0 ? ['None (the block only deletes files)'] : present;
}

function verifyLaunch(run, { name, report, envs, extra = [] }) {
	return {
		role: 'verify-runner',
		name,
		report,
		text: () =>
			[
				template(run, 'verify-runner', { report, digest: envs.map((id) => digestOf(run, id)).join('\nDigest: ') }).trimEnd(),
				`Environments: ${envs.join(', ')}`,
				`Base branch: ${run.binding.ci.base_branch ?? 'main'}`,
				...list('Created/Modified files of the block', presentFiles(run)),
				...extra,
			].join('\n'),
	};
}

function foreignOnly(run, reports) {
	const changed = changedSince(run, blockStart(run));
	const failing = reports.filter((report) => failedRows(read(run, report)).length > 0);
	const accepts = [];
	for (const report of failing) {
		const text = read(run, report);
		const solo = soloFiles(text);
		if (solo.length === 0 || solo.some((item) => !item.alone || changed.includes(item.file))) return null;
		for (const command of failedRows(text)) for (const item of solo) accepts.push([command, item.file]);
	}
	return accepts;
}

function verificationNumber(run, label) {
	if (label === undefined) return run.verifyRuns + 1;
	const marks = [...metrics(run).matchAll(/^accept (\S+)_verification(\d+)$/gm)].map((match) => ({
		label: match[1],
		number: Number(match[2]),
	}));
	const own = marks.find((mark) => mark.label === label && !run.takenVerifications.has(mark.number));
	if (own) return own.number;
	let number = run.verifyRuns + 1;
	while (marks.some((mark) => mark.number === number)) number += 1;
	return number;
}

function takeVerification(run, label) {
	const number = verificationNumber(run, label);
	run.verifyRuns = Math.max(run.verifyRuns, number);
	if (label === undefined) return number;
	run.takenVerifications.add(number);
	accept(run, `${label}_verification${number}`);
	return number;
}

function harnessReplacement(run, envs) {
	const { verification } = run.binding.tests;
	const reduced = harnessCommandWithoutTest(verification);
	const runElsewhere = run.binding.environments.some(
		(environment) => envs.includes(environment.id) && environment.checks?.includes(verification.harness_test),
	);
	return reduced !== undefined && runElsewhere ? [`Command replacement: run \`${reduced}\` instead of \`${verification.harness}\`.`] : [];
}

function verifyRun(run, envs, label) {
	const number = takeVerification(run, label);
	const launches = envs.map((id) =>
		verifyLaunch(run, {
			name: `verify_run${number}_${id}`,
			report: `${RUNS}/verify_none_run${number}_${id}.md`,
			envs: [id],
			extra: [
				'Integration and e2e suites are not run by this runner.',
				`Re-run: ${number > 1 ? 'yes' : 'no'}`,
				...(id === HARNESS_ENVIRONMENT_ID ? harnessReplacement(run, envs) : []),
			],
		}),
	);
	launchMissing(run, { id: 'verify', title: `verification run ${number}` }, launches);
	const reports = launches.map((launch) => launch.report);
	run.testReports = reports;
	const failed = envs.filter((_, index) => failedRows(read(run, reports[index])).length > 0);
	if (failed.length === 0) return { number, failed };
	const accepts = foreignOnly(run, reports);
	if (accepts === null) return { number, failed, reports: reports.filter((report) => failedRows(read(run, report)).length > 0) };
	for (const [command, file] of accepts) {
		if (metrics(run).includes(`${command} ${file}\n`)) continue;
		ops(run, 'verify-accept', command, file);
	}
	if (!has(run, `${RUNS}/answer_flaky_run${number}.md`))
		halt(run, {
			id: 'verify-flaky',
			title: `run ${number} failed only on files foreign to the block that pass alone: record them, then write ${RUNS}/answer_flaky_run${number}.md`,
			fragments: ['verify-fail'],
			notes: accepts.map(([command, file]) => `Foreign «pasa solo»: ${file} (${command})`),
		});
	return { number, failed: [] };
}

function environmentsTouched(run, files) {
	const planned = run.plan.environments?.length
		? run.plan.environments
		: unique(run.plan.entries.flatMap((entry) => entry.envs.map((env) => env.env)));
	const touched = unique(files.map((file) => environmentOfFile(run, file))).filter((id) => planned.includes(id));
	return touched.length === 0 || touched.includes('shared') ? planned : touched;
}

function testFailureSlot(run, { name, stem, env, runNumber, reports }) {
	return {
		name,
		stem,
		env,
		intents: [],
		text: ({ report, answers, owed }) =>
			[
				template(run, 'fix-tests', { report, digest: digestOf(run, env) }).trimEnd(),
				...owedList(owed),
				`Environment: ${env}`,
				'--- TEST FAILURE ---',
				`Verification run ${runNumber}`,
				...reports.flatMap((path) => [`Verify report: ${path}`, ...failedRows(read(run, path)).map((command) => `FAIL ${command}`)]),
				'--- END TEST FAILURE ---',
				...list('Decisions of the orchestrator', answers),
				...pointers(planEnvs(run, env)),
			].join('\n'),
	};
}

function countFailure(run, number) {
	if (accepted(run, `verify_run${number}`)) return;
	ops(run, 'verificationFailures+1');
	accept(run, `verify_run${number}`);
}

function verifyWithRetry(run, envs, label) {
	const first = verifyRun(run, envs, label);
	if (first.failed.length === 0) return;
	countFailure(run, first.number);
	const slots = first.failed.map((env) => {
		const suffix = first.failed.length > 1 ? `_${env}` : '';
		const name = `fix-tests${first.number}${suffix}`;
		return testFailureSlot(run, { name, stem: name, env, runNumber: first.number, reports: first.reports });
	});
	const files = developers(run, { id: 'fix-tests', title: `verification run ${first.number} failed: one retry` }, slots, (result) =>
		acceptDeveloper(run, result, { entry: run.plan.entries.at(-1), batch: `fix-tests${first.number}`, phase: 'fix-tests' }),
	);
	const second = verifyRun(run, environmentsTouched(run, files), label);
	if (second.failed.length === 0) return;
	countFailure(run, second.number);
	throw new Stop(`verification run ${second.number} failed again after its retry`, 'early', ['verify-fail']);
}

function deletesSymbols(run, base) {
	const statuses = gitText(run, 'diff', '--name-status', base).split('\n');
	if (statuses.some((line) => /^[DR]/.test(line) && !line.includes(`\t${RUNS}/`))) return true;
	const signatures = gitText(run, 'diff', base)
		.split('\n')
		.map((line) => line.match(SIGNATURE))
		.filter(Boolean);
	const added = new Set(signatures.filter((match) => match[1] === '+').map((match) => match[2]));
	return signatures.some((match) => match[1] === '-' && !added.has(match[2]));
}

function blastRadius(run) {
	const base = blockStart(run);
	const files = changedSince(run, base);
	const digests = runFiles(run, /^digest_none_[a-z0-9-]+\.md$/);
	const missing = digests.filter((digest) => !read(run, digest).includes(BLAST_HEADING));
	if (missing.length > 0) {
		const consumers = files.flatMap((file) => {
			if (!has(run, file)) return [`${file}: deleted`];
			const result = tool(run, ['./ctx.mjs', './context/ctx.mjs'], ['--file', file, '--consumers']);
			return [result.status === 0 ? result.stdout.trimEnd() : `${file}: ctx failed: ${result.stderr.trim()}`];
		});
		const body = [
			BLAST_HEADING,
			'Blast radius (step 7.8): the consumers describe the code before this block, so a dependent it lists may already be changed by the diff.',
			...(consumers.length === 0 ? ['N/A — the block changes no code'] : consumers),
		].join('\n');
		for (const digest of missing) appendFileSync(join(run.cwd, digest), `\n${body}\n`);
	}
	const needsDecision = run.binding.graph !== undefined || deletesSymbols(run, base);
	if (needsDecision && !has(run, `${RUNS}/answer_blast.md`) && !/^round 1 first start /m.test(metrics(run)))
		halt(run, {
			id: 'blast-radius',
			title: `complete the blast radius in every digest, then write ${RUNS}/answer_blast.md`,
			fragments: ['blast-radius'],
		});
}

function designGroups(run, change, envs) {
	const total = Math.ceil(boardCount(run, change) / ARTBOARDS_PER_GROUP);
	return envs
		.filter((id) => environment(run, id)?.ui !== undefined)
		.flatMap((id) => Array.from({ length: total }, (_, position) => ({ env: id, group: position + 1, total })));
}

function roundFindings(run, change, round) {
	const text = read(run, `${RUNS}/review_${change}_r${round}.md`);
	const body = text.match(/^```json findings\n([\s\S]*?)\n```/m)?.[1];
	return body === undefined ? [] : JSON.parse(body);
}

function captureChanged(run, report) {
	const sums = [...read(run, report).matchAll(/^([0-9a-f]{64})\s+\*?(\S+)/gm)];
	if (sums.length === 0) return true;
	return sums.some(([, sum, path]) => {
		const file = join(run.cwd, path);
		return !existsSync(file) || createHash('sha256').update(readFileSync(file)).digest('hex') !== sum;
	});
}

function detectedEnvironments(run) {
	const first = runFiles(run, new RegExp(`^digest_${run.change}_[a-z0-9-]+\\.md$`))[0];
	return first === undefined ? [] : [first.match(/_([a-z0-9-]+)\.md$/)[1]];
}

function panelScope(run, change, round, base) {
	const files = changedSince(run, base);
	const touched = digested(run, unique(files.map((file) => environmentOfFile(run, file))));
	const secured = (id) => environment(run, id)?.security_review === true;
	const detected = detectedEnvironments(run);
	if (round === 1) {
		const reviewers = touched.length > 0 ? touched : detected;
		return { files, touched, reviewers, security: touched.some(secured), groups: designGroups(run, change, touched) };
	}
	const previous = roundFindings(run, change, round - 1);
	const open = previous.flatMap((finding) => [
		...finding.sources.filter((source) => source.startsWith('reviewer_')).map((source) => source.slice('reviewer_'.length)),
		environmentOfFile(run, finding.file),
	]);
	const holding = digested(run, unique([...touched, ...open]));
	const reviewers = holding.length > 0 ? holding : detected;
	const security = touched.some(secured) || previous.some((finding) => finding.sources.includes('security'));
	const uiEnvs = environmentsOf(run.binding).map((entry) => entry.id);
	const groups = designGroups(run, change, uiEnvs).filter(({ env, group }) => {
		const source = `design_${env}-g${group}`;
		if (previous.some((finding) => finding.sources.includes(source))) return true;
		const reports = runFiles(run, new RegExp(`^review_${change}_r\\d+_${source}\\.md$`));
		const latest = reports.sort((left, right) => Number(left.match(/_r(\d+)_/)[1]) - Number(right.match(/_r(\d+)_/)[1])).at(-1);
		return latest !== undefined && captureChanged(run, latest);
	});
	return { files, touched, reviewers, security, groups };
}

function latestVerifyReports(run) {
	const latest = new Map();
	for (const path of runFiles(run, /^verify_none_run\d+_[a-z0-9-]+\.md$/)) {
		const [, number, env] = path.match(/run(\d+)_([a-z0-9-]+)\.md$/);
		if ((latest.get(env)?.number ?? 0) < Number(number)) latest.set(env, { number: Number(number), path });
	}
	return [...[...latest.values()].map((item) => item.path), ...runFiles(run, /^verify_none_r\d+_final\d+\.md$/)];
}

function entries(run, kind) {
	const result = tool(run, ['./run-metrics.mjs'], ['entries', METRICS, kind]);
	return result.status === 0 ? result.stdout.trim() : `${kind}: unavailable (${result.stderr.trim()})`;
}

function specBlock(run, change) {
	const spec = read(run, `${RUNS}/spec_${change}.md`).trim();
	const body = run.afterApproval
		? `No change spec: change after approval of ${change}; conformance was checked when the block was approved.`
		: spec || 'No change spec: none was recorded; the ## Intent of the digest is the reference.';
	return ['--- CHANGE SPEC ---', body, '--- END CHANGE SPEC ---'];
}

function claimsBlock(run) {
	if (run.change !== 'none') return [];
	return ['--- ORCHESTRATOR CLAIMS ---', `Plan: ${PLAN}`, entries(run, 'decisions'), entries(run, 'doubts'), '--- END ORCHESTRATOR CLAIMS ---'];
}

function resultsBlock(run) {
	if (run.change !== 'none') return [];
	return ['--- TEST RESULTS ---', 'Status: PASS', `Verify reports: ${latestVerifyReports(run).join(', ') || 'none'}`, '--- END TEST RESULTS ---'];
}

function devReports(run) {
	return run.change === 'none' ? runFiles(run, /^dev_none_.+\.md$/) : [];
}

function digestSkills(run, envs) {
	const lines = envs.flatMap((id) =>
		(
			read(run, digestOf(run, id))
				.split(/^## Skills\s*$/m)[1]
				?.split(/^(?:## |--- )/m)[0] ?? ''
		)
			.trim()
			.split('\n'),
	);
	const listed = unique(lines.filter(Boolean));
	return ['## Skills', ...(listed.length === 0 ? ['None'] : listed)];
}

const skillsOf = (run, envs) => (run.change === 'none' ? pointers(envs.flatMap((id) => planEnvs(run, id))) : digestSkills(run, envs));

function reviewContext(run) {
	const context = run.change === 'none' ? '' : read(run, `${RUNS}/context_${run.change}.md`).trim();
	return context === '' ? [] : [context];
}

function stillRed(run, round) {
	if (run.change !== 'none' || round === 1) return [];
	const finals = new RegExp(`^verify_none_(r${round - 1}b?|handback\\d+)_final2\\.md$`);
	return runFiles(run, finals).flatMap((path) => failedRows(read(run, path)).map((command) => `Final run still red: ${command} (${path})`));
}

function reviewerText(run, { name, report, envs, diffPaths, base, round, rejected }) {
	const digests = envs.map((id) => digestOf(run, id));
	const developed = devReports(run);
	const gaps = unique([...developed.flatMap((path) => issuesOf(run, path)), ...linesWith(run, developed, 'Handed on:'), ...stillRed(run, round)]);
	const domains = envs.map((id) => `${id}: ${environment(run, id)?.domain_design_paths?.join(', ') || 'none'}`);
	const refuted = devReports(run).flatMap((path) =>
		[...read(run, path).matchAll(/^\| *(F\d+) *\| *([^|]+?) *\| *passes\b/gm)].map((match) => `Refuted by repro: ${match[1]} — ${match[2]}`),
	);
	const previous = `${RUNS}/review_${run.change}_r${round - 1}.md`;
	const rereview =
		round > 1 && has(run, previous)
			? [
					'--- PREVIOUS REVIEW ---',
					`Round: ${round - 1}`,
					`Path: ${previous}`,
					'--- END PREVIOUS REVIEW ---',
					'--- FIX DIFF ---',
					`Command: git diff ${base} -- ${diffPaths}`,
					`Newly created files: ${
						gitText(run, 'ls-files', '--others', '--exclude-standard')
							.split('\n')
							.filter((file) => file && !file.startsWith(RUNS))
							.join(', ') || 'none'
					}`,
					'--- END FIX DIFF ---',
					...refuted,
				]
			: [];
	return [
		template(run, name, { report, digest: digests.join('\nDigest: ') }).trimEnd(),
		`Change: ${run.change}`,
		`Round: ${round}`,
		`Environment: ${envs.join(', ')}`,
		`Diff: git diff ${range(run, base)} --stat; git diff ${range(run, base)} -- ${diffPaths}; git status --short`,
		...reviewContext(run),
		...resultsBlock(run),
		...list('Developer reports', devReports(run)),
		`Domain design paths: ${domains.join('; ')}`,
		...specBlock(run, run.change),
		...claimsBlock(run),
		...rereview,
		...list('Known gaps', gaps),
		...(rejected ? [`${REJECTED}${rejected}`] : []),
		...skillsOf(run, envs),
	].join('\n');
}

// biome-ignore lint/complexity/useMaxParams: pre-existing: removed by the refactor issue
// biome-ignore lint/complexity/noExcessiveLinesPerFunction: pre-existing: removed by the refactor issue
function panelLaunches(run, change, round, base, rejected) {
	const scope = panelScope(run, change, round, base);
	const prefix = change === 'none' ? '' : `${change}_`;
	const report = (suffix) => `${RUNS}/review_${change}_r${round}_${suffix}.md`;
	const paths = (ids) => unique(ids.flatMap((id) => environment(run, id)?.paths ?? [])).join(' ') || '.';
	const launches = scope.reviewers.map((id) => ({
		role: 'reviewer',
		name: `${prefix}r${round}_reviewer_${id}`,
		report: report(`reviewer_${id}`),
		text: () =>
			reviewerText(run, {
				name: 'reviewer',
				report: report(`reviewer_${id}`),
				envs: [id],
				diffPaths: scope.touched.length === 0 ? '.' : paths([id]),
				base,
				round,
				rejected: rejected[report(`reviewer_${id}`)],
			}),
	}));
	if (scope.security)
		launches.push({
			role: 'reviewer-security',
			name: `${prefix}r${round}_security`,
			report: report('security'),
			text: () =>
				reviewerText(run, {
					name: 'reviewer-security',
					report: report('security'),
					envs: scope.touched.length > 0 ? scope.touched : scope.reviewers,
					diffPaths: '.',
					base,
					round,
					rejected: rejected[report('security')],
				}),
		});
	for (const { env, group, total } of scope.groups) {
		const path = report(`design_${env}-g${group}`);
		launches.push({
			role: 'design-reviewer',
			name: `${prefix}r${round}_design_${env}-g${group}`,
			report: path,
			text: () =>
				[
					template(run, 'design-reviewer', { report: path, digest: digestOf(run, env) }).trimEnd(),
					`Change: ${change}`,
					`Round: ${round}`,
					`Group ${group} of ${total}`,
					'Diff: git status --short',
					...reviewContext(run),
					...list('Developer reports (local captures)', devReports(run)),
					`Captures directory: ${run.binding.tests.ui_evidence_dir}`,
					...resultsBlock(run),
					...specBlock(run, change),
					...claimsBlock(run),
					...(rejected[path] ? [`${REJECTED}${rejected[path]}`] : []),
				].join('\n'),
		});
	}
	return launches;
}

function reopenedTwice(run, change, round) {
	const current = roundFindings(run, change, round);
	const previous = round > 1 ? roundFindings(run, change, round - 1) : [];
	const earlier = Array.from({ length: round - 1 }, (_, position) => roundFindings(run, change, position + 1)).flat();
	return current
		.filter(
			(finding) =>
				(finding.prior && previous.some((item) => item.id === finding.id && item.prior)) ||
				(finding.reopens && earlier.some((item) => item.id === finding.reopens && (item.reopens || item.prior))),
		)
		.map((finding) => finding.id);
}

function verdictOf(run, change, round) {
	return read(run, `${RUNS}/review_${change}_r${round}.md`).match(/^### Verdict: (\S+)/m)?.[1];
}

function describeVerdict(run, change, round) {
	const findings = roundFindings(run, change, round);
	return [
		`Result: ${RUNS}/review_${change}_r${round}.md`,
		...findings.map((item) => `${item.id} ${item.severity} ${item.category} ${item.file}:${item.line} — ${item.claim}`),
		`Verdict: ${verdictOf(run, change, round)}`,
		`Reopened twice: ${reopenedTwice(run, change, round).join(' ') || 'none'}`,
	];
}

function consolidate(run, command, change, round) {
	return tool(run, ['./review-consolidate.mjs'], [command, '--change', change, '--round', String(round)]);
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: pre-existing: removed by the refactor issue
function panelRound(run, change, round, base) {
	if (verdictOf(run, change, round)) return verdictOf(run, change, round);
	const step = { id: 'panel', title: `review round ${round}` };
	const rejected = {};
	let checked;
	for (;;) {
		const launches = panelLaunches(run, change, round, base, rejected);
		if (launches.length === 0) throw new Refusal(`round ${round} has no reviewer to launch: the diff from ${base} touches nothing`);
		launchMissing(run, step, launches);
		checked = consolidate(run, 'check', change, round);
		if (checked.status === 0) break;
		const culprit = launches.find((launch) => checked.stderr.includes(launch.report));
		if (culprit === undefined || rejected[culprit.report]) throw new Refusal(checked.stderr.trim());
		rejected[culprit.report] = checked.stderr.trim().replace(/\s*\n\s*/g, ' ');
		remove(run, culprit.report);
	}
	const needed = checked.stdout.match(/^Needs verification: (.*)$/m)?.[1] ?? 'none';
	if (needed !== 'none') {
		const ids = needed.split(' ');
		const report = `${RUNS}/review_${change}_r${round}_verify.md`;
		const listed = checked.stdout.split('\n').filter((line) => ids.includes(line.split(' ')[0]));
		const envs = unique(
			roundFindings(run, change, round)
				.filter((item) => ids.includes(item.id))
				.map((item) => environmentOfFile(run, item.file)),
		);
		const owning = digested(run, envs);
		const holding = owning.length > 0 ? owning : detectedEnvironments(run);
		const launch = {
			role: 'finding-verifier',
			name: `${change === 'none' ? '' : `${change}_`}r${round}_verify`,
			report,
			text: () =>
				[
					template(run, 'finding-verifier', {
						report,
						digest: (holding.length > 0 ? holding : ['none']).map((id) => digestOf(run, id)).join('\nDigest: '),
					}).trimEnd(),
					...list('Findings', listed),
					`Diff: git diff ${range(run, base)}`,
					...reviewContext(run),
					...(listed.some((line) => / Correctness /.test(line)) ? specBlock(run, change) : []),
					...skillsOf(run, holding),
				].join('\n'),
		};
		launchMissing(run, { id: 'verify-findings', title: `verify the findings of round ${round}` }, [launch]);
	}
	const finalized = consolidate(run, 'finalize', change, round);
	if (finalized.status !== 0) throw new Refusal(finalized.stderr.trim());
	return verdictOf(run, change, round);
}

function fixListIds(run, path) {
	return unique([...read(run, path).matchAll(/^\s*-\s*(F\d+)\b/gm)].map((match) => match[1]));
}

function snapshotOf(run, path) {
	const recorded = read(run, path).match(/^Snapshot: (\S+)/m)?.[1];
	if (recorded) return recorded;
	const snapshot = gitText(run, 'stash', 'create') || gitText(run, 'rev-parse', 'HEAD');
	appendFileSync(join(run.cwd, path), `\nSnapshot: ${snapshot}\n`);
	return snapshot;
}

function fixSlot(run, { label, env, several, items, source, list: listPath }) {
	const suffix = several ? `_${env}` : '';
	const name = `${label}${suffix}`;
	const text = read(run, listPath);
	const high = /risk: high/.test(text);
	const intent = `${RUNS}/intent_none_${name}.md`;
	return {
		name,
		stem: name,
		env,
		intents: high ? [intent] : [],
		text: ({ report, answers, owed }) => {
			const captures = items.filter((item) => item.category === 'Design').map((item) => item.file);
			return [
				template(run, 'fix', { report, digest: digestOf(run, env) }).trimEnd(),
				`Environment: ${env}`,
				`Task: ${run.plan.entries.map((entry) => entry.id).join(', ')}; none — the fix list below`,
				...(items.length > 0 ? [`Findings: ${source}`] : []),
				...list(
					'Fix list',
					items.map((item) => `${item.id} ${item.severity}${item.repro ? ` — repro: ${item.repro}` : ''}`),
				),
				`Fix list notes: ${listPath}`,
				`risk: ${high ? `high; intent path ${intent}` : 'normal'}`,
				...(captures.length > 0 && designReference(run, env) ? ['UI batch', ...list('Captures', captures)] : []),
				...owedList(owed),
				...list('Decisions of the orchestrator', answers),
				...pointers(planEnvs(run, env)),
			].join('\n');
		},
	};
}

function fixRound(run, { label, batch, source, listPath, findings }) {
	const ids = fixListIds(run, listPath);
	const items = findings.filter((finding) => ids.includes(finding.id));
	const planned = environmentsTouched(
		run,
		items.map((item) => item.file),
	);
	const envOfItem = (item) =>
		digested(run, [
			environmentOfFile(run, item.file),
			item.sources
				?.find((s) => s.startsWith('design_'))
				?.slice(7)
				.replace(/-g\d+$/, ''),
		])[0] ?? planned[0];
	const envs = items.length > 0 ? unique(items.map(envOfItem)) : planned;
	snapshotOf(run, listPath);
	if (!accepted(run, `${label}_started`)) {
		ops(run, 'fixRounds+1');
		accept(run, `${label}_started`);
	}
	const slots = envs.map((env) =>
		fixSlot(run, { label, env, several: envs.length > 1, items: items.filter((item) => envOfItem(item) === env), source, list: listPath }),
	);
	const files = developers(run, { id: 'fix', title: `fix round ${label}` }, slots, (result) =>
		acceptDeveloper(run, result, { entry: run.plan.entries.at(-1), batch, phase: 'fix' }),
	);
	verifyWithRetry(run, environmentsTouched(run, files), label);
	return { files, snapshot: snapshotOf(run, listPath) };
}

function kindFiles(run, files, { inSession } = {}) {
	return (run.binding.tests.kinds ?? [])
		.filter((kind) => inSession === undefined || kind.in_session === inSession)
		.map((kind) => ({
			id: kind.id,
			files: files.filter((file) => has(run, file) && kind.files.some((glob) => posix.matchesGlob(file, glob))),
		}))
		.filter((kind) => kind.files.length > 0);
}

function chosenFiles(run, answer) {
	return read(run, answer)
		.split('\n')
		.map((line) => line.replace(/^\s*-\s*/, '').trim())
		.filter((line) => line !== '' && line !== 'None' && has(run, line));
}

function namesFile(file, files) {
	const parts = file.split('/');
	const suffixes = parts.map((_, index) => parts.slice(-(index + 1)).join('/'));
	const own = suffixes.find((suffix) => files.every((other) => other === file || !`/${other}`.endsWith(`/${suffix}`))) ?? file;
	const pattern = new RegExp(`(?<![\\w.-])${own.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`);
	return (line) => pattern.test(line);
}

function failedFiles(run, report, files) {
	const text = read(run, report);
	const failed = failedRows(text);
	const passed = commandRows(text, 'PASS');
	const output = failed.flatMap((command) => text.split(`#### \`${command}\``)[1]?.split(/^##/m)[0].split('\n') ?? []);
	const failures = output.filter((line) => /FAIL|failed|Error|✘|✗|×/.test(line));
	const passes = output.filter((line) => !failures.includes(line) && /✓|✔|\bPASS\b|\bpassed\b|^\s*ok\b/.test(line));
	const remaining = files.filter((file) => {
		const names = namesFile(file, files);
		if (passed.some(names) && !failed.some(names)) return false;
		return failures.some(names) || !passes.some(names);
	});
	return remaining.length > 0 ? remaining : files;
}

function finalRunOfRound(run, label) {
	const nonInSession = (run.binding.tests.kinds ?? []).filter((kind) => !kind.in_session);
	if (nonInSession.length === 0) return;
	const answer = `${RUNS}/answer_run_${label}.md`;
	if (!has(run, answer))
		halt(run, {
			id: 'fix-round-run',
			title: `list in ${answer} the files the test-impact skill maps to the fix (one per line, or None)`,
			fragments: ['deliver'],
		});
	const files = unique([...kindFiles(run, unique(run.files), { inSession: false }).flatMap((kind) => kind.files), ...chosenFiles(run, answer)]);
	if (files.length === 0) return;
	const envs = environmentsTouched(run, files);
	const launch = (number, listed) => {
		const name = `verify_${label}_final${number}`;
		const report = `${RUNS}/verify_none_${label.replace('fix', 'r')}_final${number}.md`;
		return verifyLaunch(run, { name, report, envs, extra: ['Final-run mode.', ...list('Files', listed)] });
	};
	launchMissing(run, { id: 'fix-round-run', title: `integration and e2e run of ${label}` }, [launch(1, files)]);
	const first = launch(1, files).report;
	if (failedRows(read(run, first)).length === 0) return;
	const slot = testFailureSlot(run, {
		name: `${label}-tests`,
		stem: `${label}-tests`,
		env: envs[0],
		runNumber: 1,
		reports: [first],
	});
	developers(run, { id: 'fix-tests', title: `the run of ${label} failed` }, [{ ...slot, owned: envs }], (result) =>
		acceptDeveloper(run, result, { entry: run.plan.entries.at(-1), batch: `${label}-tests`, phase: 'fix-tests' }),
	);
	launchMissing(run, { id: 'fix-round-run', title: `re-run of the failed files of ${label}` }, [launch(2, failedFiles(run, first, files))]);
}

function stalled(run, round) {
	const critical = (number) => Number(metrics(run).match(new RegExp(`^round ${number} findings critical=(\\d+)`, 'm'))?.[1] ?? 0);
	let count = 0;
	for (let number = 2; number <= round; number += 1) {
		if (verdictOf(run, 'none', number) === 'APPROVED' || critical(number) < critical(number - 1)) count = 0;
		else count += 1;
		if (count >= 2 && number < round && has(run, `${RUNS}/fixlist_r${number}.md`)) count = 0;
	}
	return count >= 2;
}

function decideFindings(run, round, title) {
	halt(run, {
		id: 'decide-findings',
		title,
		fragments: ['decide-findings'],
		notes: describeVerdict(run, 'none', round),
	});
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: pre-existing: removed by the refactor issue
function reviewRounds(run, state) {
	for (;;) {
		const round = state.round;
		once(run, /^review start /m, 'verify:end', 'review:start');
		if (!verdictOf(run, 'none', round))
			once(run, new RegExp(`^round ${round} \\w+ start `, 'm'), `round:${round}:${round === 1 ? 'first' : 'fix'}:start`);
		const verdict = panelRound(run, 'none', round, state.base);
		const findings = roundFindings(run, 'none', round);
		const listPath = `${RUNS}/fixlist_r${round}.md`;
		if (verdict === 'APPROVED' && findings.length === 0) return openDoubts(run).length > 0 ? 'needs-decision' : 'approved';
		if (verdict === 'CHANGES_REQUESTED' && !has(run, listPath) && round > 1 && stalled(run, round)) {
			for (const item of findings) register(run, 'decision', `Not fixed (stalled): ${item.file}:${item.line} — ${item.claim}`);
			throw new Stop('no converge: two re-reviews did not lower the open CRITICALs', 'stalled');
		}
		if (!has(run, listPath))
			decideFindings(run, round, `classify every finding of round ${round} and write ${listPath} (empty when nothing is fixable)`);
		const ids = fixListIds(run, listPath);
		const criticalFixed = findings.some((item) => item.severity === 'CRITICAL' && ids.includes(item.id));
		const waits = openDoubts(run).length > 0 && !criticalFixed;
		const answered = `${RUNS}/fixlist_r${round}b.md`;
		if (ids.length === 0 && !has(run, answered)) {
			if (waits) return 'needs-decision';
			if (verdict === 'APPROVED') return 'approved';
			throw new Stop('empty fix list: every finding of a CHANGES_REQUESTED round is out of hand', 'early');
		}
		const fix = { label: `fix${round}`, batch: `fix ${round}`, source: `${RUNS}/review_none.md`, listPath, findings };
		let done = ids.length > 0 ? fixRound(run, fix) : null;
		if (done) finalRunOfRound(run, fix.label);
		if (has(run, answered)) {
			const again = fixRound(run, { ...fix, label: `fix${round}b`, batch: `fix ${round}b`, listPath: answered });
			finalRunOfRound(run, `fix${round}b`);
			done = { snapshot: done?.snapshot ?? again.snapshot };
		} else if (verdict === 'APPROVED') return openDoubts(run).length > 0 ? 'needs-decision' : 'approved';
		else if (waits) return 'needs-decision';
		state.base = done.snapshot;
		state.round += 1;
	}
}

function migrationFolders(run) {
	const folder = run.binding.migrations?.folder;
	if (!folder || folder === 'none') return [];
	return unique(
		changedSince(run, blockStart(run))
			.filter((file) => file.startsWith(folder))
			.map((file) => file.slice(0, folder.length) + file.slice(folder.length).split('/')[0])
			.filter((path) => path !== run.binding.migrations.lock_file),
	);
}

function revertPlanner(run) {
	const folders = migrationFolders(run);
	if (folders.length === 0) return;
	const report = `${RUNS}/revert_none.md`;
	const start = blockStart(run);
	const env = environmentOfFile(run, `${folders[0]}/x`) ?? run.plan.environments[0];
	const launch = {
		role: 'revert-planner',
		name: 'revert',
		report,
		text: () =>
			[
				template(run, 'revert-planner', { report, digest: digestOf(run, env) }).trimEnd(),
				`Base: origin/${run.binding.ci.base_branch ?? 'main'} (merge-base ${start})`,
				...list('Migration folders', folders),
			].join('\n'),
	};
	try {
		launchMissing(run, { id: 'rollback', title: 'assess the migrations', fragments: ['migrations'] }, [launch]);
	} catch (error) {
		if (!(error instanceof Stop)) throw error;
		register(run, 'decision', 'Rollback: not assessed — the revert-planner left no report');
	}
}

function unresolvedFindings(run) {
	return roundFindings(run, 'none', run.round).map((item) => `${item.id} ${item.severity} ${item.file}:${item.line} — ${item.claim}`);
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: pre-existing: removed by the refactor issue
// biome-ignore lint/complexity/noExcessiveLinesPerFunction: pre-existing: removed by the refactor issue
function writeResult(run, stop, end) {
	const start = blockStart(run);
	const branch = gitText(run, 'rev-parse', '--abbrev-ref', 'HEAD');
	const base = run.binding.ci.base_branch ?? 'main';
	const events = run.binding.telemetry.events_log.replace(/^~/, homedir());
	const section = tool(run, ['./run-metrics.mjs'], ['section', events, METRICS, '--base', start]);
	const rollback = read(run, `${RUNS}/revert_none.md`)
		.split(/^### [^\n]*$/m)
		.at(-1)
		?.trim();
	const rejected = runFiles(run, /^review_none_r\d+\.md$/).flatMap((path) =>
		reportSection(run, path, 'Rejected')
			.split('\n')
			.filter((line) => line.startsWith('- ')),
	);
	const doubts = entries(run, 'doubts');
	const first = doubts.includes('what-change');
	const text = [
		read(run, SUMMARY).trim(),
		...(end === 'approved' ? [] : [`Run ended unapproved — ${stop ?? end} (round ${run.round})`]),
		...(first ? [doubts] : []),
		...(run.plan
			? [
					'## Plan',
					read(run, PLAN)
						.replace(/^# .*\n/, '')
						.trim(),
				]
			: []),
		entries(run, 'decisions'),
		...(first ? [] : [doubts]),
		entries(run, 'follow-ups'),
		'## Changes',
		`${gitText(run, 'diff', '--stat', start)}\n${gitText(run, 'status', '--short')}`.trim(),
		'## Verification',
		latestVerifyReports(run).join(', ') || 'None',
		'## Review',
		`Verdict: ${end === 'approved' ? 'APPROVED' : `unapproved — ${stop ?? end}`}`,
		...list('Rejected findings', rejected),
		...(end === 'approved' ? [] : list('Unresolved findings', unresolvedFindings(run))),
		...(has(run, `${RUNS}/revert_none.md`) ? [`## ${run.binding.reports?.sections?.rollback ?? 'Rollback'}`, rollback] : []),
		section.status === 0 ? section.stdout.trim() : '## Metrics\nnot measured',
		'## deliver-pr Inputs',
		'- Change: none',
		`- **Base**: ${base}`,
		`- **Push target**: ${branch}`,
		`- Block verdict: ${end === 'approved' ? 'APPROVED' : `unapproved — ${stop ?? end}`}`,
		...(run.finalRun ? [`Final run: ${run.finalRun}`] : []),
		'## Commits',
		run.afterApproval ? run.afterPanel.join('\n') || 'None' : 'None',
	].join('\n\n');
	write(run, RESULT, `${text}\n`);
}

function recordEnd(run, end) {
	const last = [...metrics(run).matchAll(/^end (\S+)$/gm)].at(-1)?.[1];
	if (last === end) return null;
	const result = runState([`end=${end}`], { cwd: run.cwd, now: run.now });
	return result.code === 0 ? null : result.stderr.trim();
}

const deliverName = (turn) => (turn === 1 ? 'deliver' : `deliver-r${turn}`);

const nextEndRun = (run) => `end_run${run.verifyRuns + 1}`;

function endRun(run) {
	accept(run, nextEndRun(run));
	verifyWithRetry(run, environmentsTouched(run, run.files));
}

function isEndRun(run, turn) {
	if (accepted(run, nextEndRun(run))) return true;
	const lines = metrics(run).split('\n');
	const delivery = lines.findIndex((line) => line.startsWith(`launch ${deliverName(turn)} `));
	return lines.slice(0, delivery + 1).some((line) => line.startsWith(`launch verify_run${run.verifyRuns + 1}_`));
}

function replayEndRuns(run, turn) {
	while (isEndRun(run, turn)) endRun(run);
}

function isAnswered(run, turn) {
	const name = deliverName(turn);
	return attempts(run, name) > 0 && has(run, `${RUNS}/answer_${name}.md`);
}

function terminal(run, { stop, end, delivery }, fragments = []) {
	if (run.plan) revertPlanner(run);
	if (isAnswered(run, delivery)) return replayEndRuns(run, delivery);
	if (!has(run, SUMMARY))
		halt(run, {
			id: 'summary',
			title: stop ? `stopped: ${stop}; write ${SUMMARY}` : `write ${SUMMARY}`,
			fragments: [...fragments, 'summary'],
			notes: run.plan && /^round 1 /m.test(metrics(run)) ? describeVerdict(run, 'none', run.round) : [],
		});
	let refusal = recordEnd(run, end);
	while (end === 'approved' && run.plan && (refusal?.includes('verified green') || isEndRun(run, delivery))) {
		endRun(run);
		refusal = recordEnd(run, end);
	}
	if (refusal && end !== 'early') throw new Refusal(refusal);
	if (/^review start /m.test(metrics(run))) once(run, /^review end /m, 'review:end');
	writeResult(run, stop, end);
}

function updateBase(run) {
	const base = run.binding.ci.base_branch ?? 'main';
	if (gitText(run, 'remote') === '') return;
	git(run, 'fetch', '--no-tags', 'origin', base);
	if (git(run, 'merge-base', '--is-ancestor', `origin/${base}`, 'HEAD').status === 0) return;
	const merged = git(run, 'merge', '--no-commit', '--no-edit', `origin/${base}`);
	if (merged.status === 0 && git(run, 'commit', '--no-edit').status === 0) return;
	halt(run, {
		id: 'base-merge',
		title: `the merge of origin/${base} conflicts: resolve it through a fix round, then commit it`,
		fragments: ['deliver'],
		notes: [gitText(run, 'diff', '--name-only', '--diff-filter=U')],
	});
}

function deliverLaunches(run, name, turn) {
	const report = `${RUNS}/deliver_none${turn === 1 ? '' : `-r${turn}`}.md`;
	const deliverer = {
		role: 'deliverer',
		name,
		report,
		stale: [`${RUNS}/answer_${name}.md`],
		text: () =>
			[
				template(run, 'deliverer', { report, digest: 'none' })
					.replace(/^Digest: none\n/m, '')
					.trimEnd(),
				`Context: ${metrics(run).match(/^context (\S+)/m)?.[1] ?? 'interactive'}`,
				`Result file: ${RESULT}`,
			].join('\n'),
	};
	const files = kindFiles(run, unique(run.files), { inSession: false }).flatMap((kind) => kind.files);
	const answer = `${RUNS}/answer_final.md`;
	const nonInSession = (run.binding.tests.kinds ?? []).some((kind) => !kind.in_session);
	if (nonInSession && !has(run, answer))
		halt(run, {
			id: 'final-run',
			title: `list in ${answer} the impacted files the test-impact skill chooses (one per line, or None)`,
			fragments: ['deliver'],
		});
	const listed = unique([...files, ...(nonInSession ? chosenFiles(run, answer) : [])]);
	if (listed.length === 0 || turn > 1) return { deliverer, launches: [deliverer] };
	const finalReport = `${RUNS}/verify_none_final1.md`;
	const final = {
		role: 'verify-runner',
		name: 'final1',
		report: finalReport,
		text: () =>
			[
				template(run, 'final-run', {
					report: finalReport,
					digest: run.plan.environments.map((id) => digestOf(run, id)).join('\nDigest: '),
				}).trimEnd(),
				`Environments: ${environmentsTouched(run, listed).join(', ')}`,
				...list('Created/Modified files of the block', presentFiles(run)),
				...list('Files', listed),
			].join('\n'),
	};
	run.finalRun = `running — ${finalReport}`;
	return { deliverer, launches: [deliverer, final] };
}

function deliver(run, state) {
	const turn = state.delivery;
	const name = deliverName(turn);
	if (turn === 1 && attempts(run, name) === 0) {
		updateBase(run);
		once(run, /^deliver start /m, 'deliver:start');
	}
	const { deliverer, launches } = deliverLaunches(run, name, turn);
	const answer = `${RUNS}/answer_${name}.md`;
	const state_ = status(run, deliverer.name, deliverer.report);
	if (state_ === 'absent' || (launches.length > 1 && status(run, launches[1].name, launches[1].report) === 'absent')) {
		if (run.finalRun) writeResult(run, state.stop, state.end);
		launchMissing(run, { id: 'deliver', title: 'deliver the block' }, launches);
	}
	if (state_ === 'done' && !has(run, answer))
		return halt(run, {
			id: 'done',
			title: `print the Delivery summary of ${deliverer.report}`,
			fragments: ['deliver', 'pr-events'],
			last: true,
		});
	if (!has(run, answer))
		halt(run, {
			id: 'handback',
			title: `run the handback of ${deliverer.report}: write its fix list in ${answer}`,
			fragments: ['deliver'],
		});
	state.delivery += 1;
	run.afterApproval = true;
	if (/^Relaunch\b/m.test(read(run, answer))) return;
	const fix = { label: `handback${turn}`, batch: `fix after approval ${turn}`, source: deliverer.report, listPath: answer, findings: [] };
	const done = fixRound(run, fix);
	const excluded = run.binding.ci.review_excluded_paths ?? [];
	const reviewable = done.files.filter((file) => !excluded.some((glob) => posix.matchesGlob(file, glob)));
	if (state.end !== 'approved' || reviewable.length === 0) return;
	if (!accepted(run, `${fix.label}_summary`)) {
		remove(run, SUMMARY);
		accept(run, `${fix.label}_summary`);
	}
	state.base = done.snapshot;
	state.round += 1;
	state.review = true;
}

function deliverStopped(run, state, error) {
	const stopped = { ...state, end: error.end, stop: error.reason };
	let { fragments } = error;
	for (;;) {
		const turn = stopped.delivery;
		try {
			terminal(run, stopped, fragments);
			if (run.noPr) return block(run, { id: 'done', title: `stopped: ${stopped.stop}; present ${RESULT}`, last: true });
			deliver(run, stopped);
		} catch (failure) {
			if (failure instanceof Stop) recordFailure(run, failure);
			if (!(failure instanceof Stop) || stopped.delivery === turn) throw failure;
			Object.assign(stopped, { end: failure.end, stop: failure.reason });
			({ fragments } = failure);
		}
	}
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: pre-existing: removed by the refactor issue
function walk(run) {
	if (!has(run, PLAN)) {
		if (!has(run, SUMMARY)) halt(run, { id: 'plan', title: `plan the issue and write ${PLAN}`, fragments: ['plan'] });
		terminal(run, { stop: 'stopped before implementing', end: 'early', delivery: 1 });
		return block(run, { id: 'done', title: `print ${RESULT}`, last: true });
	}
	if (!has(run, METRICS)) throw new Refusal(`${METRICS} is missing: run node .agent-factory/bin/run-state.mjs init first`);
	const wrongBranch = checkRun(metrics(run), gitText(run, 'rev-parse', '--abbrev-ref', 'HEAD') || null);
	if (wrongBranch) throw new Refusal(`${wrongBranch}: run node .agent-factory/bin/run-state.mjs init first`);
	run.plan = readPlan(run);
	const issue = metrics(run).match(/^issue (\S+)/m)?.[1];
	if (issue && run.plan.issue && issue !== run.plan.issue)
		throw new Refusal(`${PLAN} plans ${run.plan.issue} but the run record names ${issue}: write the plan of this run`);
	const state = { round: 1, base: null, delivery: 1, review: true, end: null, stop: null };
	try {
		implement(run);
		verifyWithRetry(run, environmentsTouched(run, []));
		blastRadius(run);
		state.base = blockStart(run);
		for (;;) {
			if (state.review) {
				run.round = state.round;
				state.end = reviewRounds(run, state);
				run.round = state.round;
				state.review = false;
				state.stop = state.end === 'needs-decision' ? 'falta una decisión' : null;
			}
			terminal(run, state);
			if (run.noPr) return block(run, { id: 'done', title: `present ${RESULT}`, fragments: ['summary'], last: true });
			deliver(run, state);
		}
	} catch (error) {
		if (!(error instanceof Stop)) throw error;
		run.round = state.round;
		recordFailure(run, error);
		return deliverStopped(run, state, error);
	}
}

function createRun({ cwd, now }, { modes, noPr = false, change = 'none' }) {
	return {
		cwd,
		now,
		modes,
		noPr,
		change,
		binding: loadProjectBinding(cwd),
		plan: null,
		files: [],
		reports: [],
		pushes: [],
		afterPanel: [],
		afterApproval: false,
		verifyRuns: 0,
		takenVerifications: new Set(),
		round: 1,
	};
}

function options(args, allowed) {
	const values = {};
	for (let index = 0; index < args.length; index += 1) {
		const name = args[index];
		if (!Object.hasOwn(allowed, name)) throw new Refusal(`unknown argument "${name}"`);
		if (allowed[name] === 'flag') values[name.slice(2)] = true;
		else {
			if (args[index + 1] === undefined) throw new Refusal(`${name} needs a value`);
			values[name.slice(2)] = args[index + 1];
			index += 1;
		}
	}
	return values;
}

export function next(args, context) {
	const values = options(args, { '--modes': 'value', '--no-pr': 'flag' });
	if (values.modes === undefined) throw new Refusal('next needs --modes <dir>');
	const run = createRun(context, { modes: values.modes, noPr: values['no-pr'] });
	try {
		return walk(run);
	} catch (error) {
		if (error instanceof Halt) return error.block;
		if (error instanceof Stop) return block(run, { id: 'stopped', title: error.reason, fragments: ['summary'] });
		throw error;
	}
}

export function panel(args, context) {
	const values = options(args, { '--change': 'value', '--round': 'value', '--base': 'value', '--head': 'value', '--modes': 'value' });
	const { change, round, base, head, modes } = values;
	if (!change || !/^[1-9]\d*$/.test(round ?? '') || !base || !modes)
		throw new Refusal('panel needs --change <c> --round <N> --base <sha> --modes <dir>');
	const number = Number(round);
	const run = createRun(context, { modes, change });
	run.head = head;
	run.follow = `Then: ${ENGINE} panel --change ${change} --round ${number} --base ${base}${head ? ` --head ${head}` : ''} --modes ${modes}`;
	if (change !== 'none') run.recordFile = `${RUNS}/review_${change}_r${number}_launches.md`;
	else if (has(run, PLAN)) run.plan = readPlan(run);
	try {
		panelRound(run, change, number, base);
		return block(run, { id: 'verdict', title: `round ${number} is consolidated`, notes: describeVerdict(run, change, number), last: true });
	} catch (error) {
		if (error instanceof Halt) return error.block;
		if (!(error instanceof Stop)) throw error;
		recordFailure(run, error);
		return block(run, { id: 'stopped', title: error.reason, last: true });
	}
}

function redArguments(args) {
	const [env, ...rest] = args;
	const paths = { '--contract': [], '--red': [] };
	let current;
	for (const arg of rest) {
		if (Object.hasOwn(paths, arg)) current = paths[arg];
		else if (current === undefined) throw new Refusal(`unknown argument "${arg}"`);
		else current.push(posix.normalize(arg));
	}
	if (!env || paths['--red'].length === 0) throw new Refusal('red needs <env> --contract <file>… --red <file>…');
	return { env, contract: paths['--contract'], tests: paths['--red'] };
}

export function red(args, context) {
	const { env, contract, tests } = redArguments(args);
	const run = createRun(context, { modes: '' });
	const plan = readPlan(run);
	const entry = plan.entries.find((item) => {
		if (!item.envs.some((part) => part.env === env)) return false;
		const suffix = `${plan.entries.length > 1 ? `_${item.id}` : ''}${item.envs.length > 1 ? `_${env}` : ''}`;
		return !new RegExp(`^accept cycle${suffix}(-r\\d+)?$`, 'm').test(metrics(run));
	});
	if (entry === undefined) throw new Refusal(`no entry of the plan is open in environment ${env}`);
	if (entry.envs.find((part) => part.env === env).exempt) throw new Refusal(`entry ${entry.id} is exempt in ${env}: it has no red commit`);
	const paths = unique([...contract, ...tests]);
	const owner = environment(run, env);
	const outside = paths.filter((path) => path.startsWith('..') || !inPaths(owner, path));
	if (outside.length > 0) throw new Refusal(`outside the paths of ${env}: ${outside.join(', ')}`);
	const globs = [...run.binding.tests.unit.files, ...(env === HARNESS_ENVIRONMENT_ID ? [HARNESS_TESTS] : [])];
	const wrong = tests.filter((path) => !globs.some((glob) => posix.matchesGlob(path, glob)));
	if (wrong.length > 0) throw new Refusal(`${wrong.join(', ')}: no unit test file of the binding (${globs.join(', ')})`);
	const lock = `${RUNS}/red-lock_${env}.md`;
	return withMutex(run, () => {
		if (has(run, lock)) throw new Refusal(`${lock} already exists: the red commit of this entry is made`);
		const result = commitPaths(run, paths, subject(entry, 'red'), env);
		if (result.error) throw new Refusal(`the red commit was rejected; fix it and call red again:\n${result.error}`);
		if (!result.sha) throw new Refusal('nothing to commit: none of the listed paths changed');
		ops(run, 'batch:red');
		write(run, lock, tests.map((path) => `${path}\n`).join(''));
		return `batch red ${result.sha}\nlocked ${tests.join(', ')} in ${lock}`;
	});
}

export function main(argv, context) {
	const [command, ...args] = argv;
	const commands = { next, red, panel };
	try {
		if (!Object.hasOwn(commands, command)) throw new Refusal(`unknown command "${command ?? ''}": next, red or panel`);
		return { code: 0, stdout: `${commands[command](args, context)}\n`, stderr: '' };
	} catch (error) {
		return { code: 1, stdout: '', stderr: `orchestrate: ${error.message}\n` };
	}
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const { code, stdout, stderr } = main(process.argv.slice(2), { cwd: repositoryRoot(process.cwd()), now: () => new Date() });
	if (stdout) process.stdout.write(stdout);
	if (stderr) process.stderr.write(stderr);
	process.exitCode = code;
}
