import { existsSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { joinArgv, plainCommandText } from './command-template.ts';
import { projectRoot } from './project-root.ts';
import type { Binding } from './scoped-runs.ts';
import { expand } from './shell-unwrap.ts';
import { segments, words } from './shell-words.ts';
import { dirsOf, matchesAny, unitRunWithDir } from './unit-dir.ts';
import { isBiomeWrite, isBlockedVerification, normalizeCommand } from './verification-patterns.ts';
import { declaredTemplates, matchesTemplate, mentionsVerifyCall, soloRunTemplates, verifiedCall, wrappedCommandText } from './verify-wrapper.ts';

const WRAPPER_SHAPE = 'node .agent-factory/bin/run-state.mjs verify <gate|final> -- <command>';

type Templates = { declared: string[]; solo: string[] };

type Project = { root: string; binding: Partial<Binding> };

function readBinding(root: string): Partial<Binding> {
	try {
		return JSON.parse(readFileSync(join(root, '.agent-factory', 'binding.json'), 'utf8'));
	} catch {
		return {};
	}
}

const matchesVerificationPattern = (text: string) => !isBiomeWrite(text) && isBlockedVerification(normalizeCommand(text));

const soloHint = (candidate: string, soloRuns: string[]) => {
	const alike = soloRuns.filter((template) => template.split(' ')[0] === candidate.split(' ')[0]);
	return alike.length === 0 ? '' : `; the scoped run of one unit file runs unwrapped, as declared: ${alike.join(' | ')}`;
};

function hiddenCommandRefusal(text: string): string | null {
	if (text.includes('<<')) {
		return `Blocked: a heredoc or here-string (<<, <<-, <<<) can hide a command from the wrapper check. The verify-runner writes its report through the file tool, never through a heredoc. Run the exact declared command through the wrapper: ${WRAPPER_SHAPE}`;
	}
	if (/[$`{}\\]/.test(text)) {
		return `Blocked: a dollar sign, a backtick, a brace or a backslash (quoted or not) can hide a command from the wrapper check. Write the declared command plain, on one line, through the wrapper: ${WRAPPER_SHAPE}`;
	}
	return null;
}

function wrappedRefusal(segment: string, command: string | undefined, templates: Templates): string | null {
	const plain = wrappedCommandText(segment);
	if (plain !== null && matchesTemplate(plain, [...templates.declared, ...templates.solo])) return null;
	return `Blocked: "${command ?? segment.trim()}" matches no check or test kind run the project declares, so run-state records nothing for it. Run the exact declared command through the wrapper: ${WRAPPER_SHAPE}`;
}

function soloPathRefusal(command: string, { root, binding }: Project): string | null {
	const run = unitRunWithDir(root, binding, command);
	if (run === undefined) return null;
	const runsThere = (file: string) =>
		run.environments.some(({ unit: { dir = '', files } }) => existsSync(join(root, dir, file)) && matchesAny(posix.join(dir, file), files));
	if (!run.ambiguous && run.files.every(runsThere)) return null;
	return `Blocked: "${command}" names a file that is no unit test file under ${dirsOf(run)}: the paths of a solo re-run are relative to that folder and name the files of one environment`;
}

function bareRefusal(segment: string, { declared, solo }: Templates, project: Project): string | null {
	const candidates = [words(segment), ...expand(segment)].map(joinArgv);
	const isDeclared = candidates.some((candidate) => matchesTemplate(candidate, declared));
	if (!isDeclared && matchesTemplate(candidates[0], solo)) {
		const plain = plainCommandText(segment);
		if (plain !== null && matchesTemplate(plain, solo)) return soloPathRefusal(plain, project);
		return `Blocked: "${segment.trim()}" holds an expansion or a shell operator the scoped run does not declare, so it is not the declared command: ${solo.join(' | ')}`;
	}
	if (!isDeclared && !candidates.some(matchesVerificationPattern)) return null;
	return `Blocked: "${segment.trim()}" is a verification command, so it runs through the wrapper that records its result for the run: ${WRAPPER_SHAPE}${soloHint(candidates[0], solo)}`;
}

function segmentRefusal(segment: string, templates: Templates, project: Project): string | null {
	const call = verifiedCall(words(segment));
	if (call !== null || mentionsVerifyCall(segment)) return wrappedRefusal(segment, call?.command, templates);
	return bareRefusal(segment, templates, project);
}

function refusal(text: string, project: Project): string | null {
	const { binding } = project;
	const hidden = hiddenCommandRefusal(text);
	if (hidden !== null) return hidden;
	const templates = { declared: declaredTemplates(binding, 'any'), solo: soloRunTemplates(binding) };
	for (const segment of segments(text)) {
		const reason = segmentRefusal(segment, templates, project);
		if (reason !== null) return reason;
	}
	return null;
}

export function decideVerifyWrapper(payload: { cwd?: unknown; tool_input?: { command?: unknown } } | null, env: NodeJS.ProcessEnv) {
	const command = payload?.tool_input?.command;
	if (typeof command !== 'string' || command.trim() === '') return undefined;
	const root = projectRoot(payload, env);
	return refusal(command, { root, binding: readBinding(root) }) ?? undefined;
}
