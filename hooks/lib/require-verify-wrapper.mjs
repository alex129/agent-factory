import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { joinArgv, plainCommandText } from './command-template.mjs';
import { projectRoot } from './project-root.mjs';
import { expand, segments, withoutHeredocs, words } from './shell-unwrap.mjs';
import { declaredTemplates, matchesTemplate, mentionsVerifyCall, soloRunTemplates, verifiedCall, wrappedCommandText } from './verify-wrapper.mjs';

const BLOCK_STATUS = 2;
const PATTERNS_FILE = join(dirname(fileURLToPath(import.meta.url)), 'verification-patterns.sh');
const WRAPPER_SHAPE = 'node .agent-factory/bin/run-state.mjs verify <gate|final> -- <command>';
const PATTERN_PROBE = 'source "$1" || exit 2; is_biome_write "$2" && exit 1; is_blocked_verification "$(normalize_command "$2")"';

function readBinding(root) {
	try {
		return JSON.parse(readFileSync(join(root, '.agent-factory', 'binding.json'), 'utf8'));
	} catch {
		return {};
	}
}

function matchesVerificationPattern(text) {
	const probe = spawnSync('bash', ['-c', PATTERN_PROBE, 'bash', PATTERNS_FILE, text], { encoding: 'utf8' });
	if (probe.status !== 0 && probe.status !== 1) throw new Error(`the verification patterns could not be read: ${probe.stderr.trim()}`);
	return probe.status === 0;
}

const soloHint = (candidate, soloRuns) => {
	const alike = soloRuns.filter((template) => template.split(' ')[0] === candidate.split(' ')[0]);
	return alike.length === 0 ? '' : `; the scoped run of one unit file runs unwrapped, as declared: ${alike.join(' | ')}`;
};

function hasHeredocOperator(text) {
	let quote = null;
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (quote) {
			if (c === '\\' && quote === '"') i++;
			else if (c === quote) quote = null;
		} else if (c === '"' || c === "'") quote = c;
		else if (c === '\\') i++;
		else if (c === '<' && text[i + 1] === '<') return true;
	}
	return false;
}

function refusal(text, binding) {
	if (hasHeredocOperator(text)) {
		return `Blocked: a heredoc or here-string (<<, <<-, <<<) can hide a command from the wrapper check. The verify-runner writes its report through the file tool, never through a heredoc. Run the exact declared command through the wrapper: ${WRAPPER_SHAPE}`;
	}
	const templates = declaredTemplates(binding, 'any');
	const soloRuns = soloRunTemplates(binding);
	for (const segment of segments(withoutHeredocs(text))) {
		const call = verifiedCall(words(segment));
		if (call !== null || mentionsVerifyCall(segment)) {
			const plain = wrappedCommandText(segment);
			if (plain !== null && matchesTemplate(plain, templates)) continue;
			return `Blocked: "${call?.command ?? segment.trim()}" matches no check or test kind run the project declares, so run-state records nothing for it. Run the exact declared command through the wrapper: ${WRAPPER_SHAPE}`;
		}
		const candidates = [words(segment), ...expand(segment)].map(joinArgv);
		const declared = candidates.some((candidate) => matchesTemplate(candidate, templates));
		if (!declared && matchesTemplate(candidates[0], soloRuns)) {
			const plain = plainCommandText(segment);
			if (plain !== null && matchesTemplate(plain, soloRuns)) continue;
			return `Blocked: "${segment.trim()}" holds an expansion or a shell operator the scoped run does not declare, so it is not the declared command: ${soloRuns.join(' | ')}`;
		}
		if (declared || candidates.some(matchesVerificationPattern)) {
			return `Blocked: "${segment.trim()}" is a verification command, so it runs through the wrapper that records its result for the run: ${WRAPPER_SHAPE}${soloHint(candidates[0], soloRuns)}`;
		}
	}
	return null;
}

try {
	const payload = JSON.parse(readFileSync(0, 'utf8'));
	const command = payload?.tool_input?.command;
	if (typeof command === 'string' && command.trim() !== '') {
		const reason = refusal(command, readBinding(projectRoot(payload, process.env)));
		if (reason !== null) {
			process.stderr.write(`${reason}\n`);
			process.exitCode = BLOCK_STATUS;
		}
	}
} catch (error) {
	process.stderr.write(`Blocked: require-verify-wrapper could not inspect the command: ${error instanceof Error ? error.message : String(error)}\n`);
	process.exitCode = BLOCK_STATUS;
}
