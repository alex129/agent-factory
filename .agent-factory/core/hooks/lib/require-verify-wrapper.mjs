import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { projectRoot } from './project-root.mjs';
import { expand, segments, withoutHeredocs, words } from './shell-unwrap.mjs';
import { declaredTemplates, matchesTemplate, soloRunTemplates, verifiedCall } from './verify-wrapper.mjs';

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

function refusal(text, binding) {
	const templates = declaredTemplates(binding, 'any');
	const soloRuns = soloRunTemplates(binding);
	for (const segment of segments(withoutHeredocs(text))) {
		const call = verifiedCall(words(segment));
		if (call !== null) {
			if (matchesTemplate(call.command, templates)) continue;
			return `Blocked: "${call.command}" matches no check or test kind run the project declares, so run-state records nothing for it. Run the exact declared command through the wrapper: ${WRAPPER_SHAPE}`;
		}
		const candidates = [words(segment), ...expand(segment)].map((argv) => argv.join(' '));
		const declared = candidates.some((candidate) => matchesTemplate(candidate, templates));
		if (!declared && matchesTemplate(candidates[0], soloRuns)) continue;
		if (declared || candidates.some(matchesVerificationPattern)) {
			return `Blocked: "${segment.trim()}" is a verification command, so it runs through the wrapper that records its result for the run: ${WRAPPER_SHAPE}`;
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
