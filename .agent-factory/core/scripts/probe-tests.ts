import { spawnSync } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { pathToFileURL } from 'node:url';
import { repositoryRoot } from '../hooks/lib/project-root.ts';
import { environmentOfFile } from './orchestrate/environments.ts';
import type { Binding } from './orchestrate/types.ts';
import { loadProjectBinding, type ProjectBinding, type ProjectEnvironment, unitTestOf } from './project-binding.ts';
import { type Probe, testFileOf, unitFileCommand } from './probe-tests/command.ts';
import { git } from './run-state/git.ts';
import type { CommandResult } from './run-state/types.ts';

const BROKEN_CONTENT = ')))\n';

type Attempt = { form: string; command: string; real: number; broken: number };

const exitOf = (root: string, command: string) => spawnSync('bash', ['-c', command], { cwd: root, stdio: 'ignore' }).status ?? 1;

const brokenCopyOf = (file: string) => {
	const marked = file.replace(/\.(test|spec)\./, '.probe-broken.$1.');
	return marked === file ? file.replace(/(\.[^./]*)?$/, '.probe-broken$1') : marked;
};

const folderOf = (path: string) => posix.normalize(path).replace(/\/$/, '');

function formsOf(environment: ProjectEnvironment, file: string): string[] {
	const declared = unitTestOf(environment)?.dir ?? '.';
	const forms = [declared, '.', ...environment.paths].map(folderOf);
	return [...new Set(forms)].filter((form) => form === '.' || file.startsWith(`${form}/`));
}

function attempt(root: string, probe: Probe & { form: string }): Attempt | undefined {
	const { form, file } = probe;
	const under = (path: string) => (form === '.' ? path : path.slice(form.length + 1));
	const broken = brokenCopyOf(file);
	const command = unitFileCommand({ ...probe, file: under(file) });
	const brokenCommand = unitFileCommand({ ...probe, file: under(broken) });
	if (command === undefined || brokenCommand === undefined) return undefined;
	const real = exitOf(root, command);
	writeFileSync(join(root, broken), BROKEN_CONTENT);
	try {
		return { form, command, real, broken: exitOf(root, brokenCommand) };
	} finally {
		rmSync(join(root, broken), { force: true });
	}
}

const works = ({ real, broken }: Attempt) => real === 0 && broken !== 0;

type Line = { text: string; failed: boolean };

function probeForms(root: string, environment: ProjectEnvironment, file: string): Line {
	const { id } = environment;
	const attempts: Attempt[] = [];
	for (const form of formsOf(environment, file)) {
		const tried = attempt(root, { environment, file, form });
		if (tried === undefined) return { text: `${id}: not verifiable — declare its unit file command in checks`, failed: true };
		attempts.push(tried);
		if (works(tried)) break;
	}
	const found = attempts.find(works);
	if (found === undefined) {
		const [{ command, real, broken }] = attempts;
		return { text: `${id}: fails — ${command} (real file exit ${real}, broken copy exit ${broken})`, failed: true };
	}
	if (found.form === folderOf(unitTestOf(environment)?.dir ?? '.')) return { text: `${id}: ok — ${found.command}`, failed: false };
	const change = found.form === '.' ? 'remove dir' : `declare dir: ${found.form}`;
	return { text: `${id}: ${change} — ${found.command}`, failed: true };
}

function buildLines(root: string, command: string | undefined): string[] {
	if (command === undefined || command === 'none') return [];
	const code = exitOf(root, command);
	return code === 0 ? [] : [`dist_build: fails — ${command} (exit ${code})`];
}

function undecidedEvidenceLines(environments: ProjectEnvironment[]): string[] {
	return environments
		.filter(({ ui, tests }) => ui?.source && ui.captures !== false && !tests.some(({ captures }) => captures))
		.map(({ id }) => `${id}: UI evidence not decided — declare a test kind with captures: true, or ui.captures: false`);
}

export function main(_argv: string[], { cwd }: { cwd: string }): CommandResult {
	const binding: ProjectBinding = loadProjectBinding(cwd);
	const built = buildLines(cwd, binding.tests?.verification?.dist_build);
	const files = git(cwd, ['ls-files', '-z'])
		.stdout.split('\0')
		.filter((file) => file !== '' && existsSync(join(cwd, file)));
	const ownerOf = (file: string) => environmentOfFile({ binding: binding as unknown as Binding }, file);
	const probed = binding.environments.flatMap((environment): Line[] => {
		if (unitTestOf(environment) === undefined) return [];
		const file = testFileOf(environment, files, ownerOf);
		return [file === undefined ? { text: `${environment.id}: no test file yet`, failed: false } : probeForms(cwd, environment, file)];
	});
	const undecided = undecidedEvidenceLines(binding.environments);
	const stdout = [...built, ...probed.map(({ text }) => text), ...undecided].map((line) => `${line}\n`).join('');
	return { code: probed.some(({ failed }) => failed) ? 1 : 0, stdout, stderr: '' };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const { code, stdout, stderr } = main(process.argv.slice(2), { cwd: repositoryRoot(process.cwd()) });
	if (stdout) process.stdout.write(stdout);
	if (stderr) process.stderr.write(stderr);
	process.exitCode = code;
}
