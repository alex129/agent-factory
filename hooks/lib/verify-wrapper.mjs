import { matchesCommandTemplate, PLAIN_CHARACTERS, plainCommandText } from './command-template.mjs';
import { baseName } from './shell-unwrap.mjs';

export const matchesTemplate = matchesCommandTemplate;

export function declaredTemplates(binding, kind) {
	const kinds = binding?.tests?.kinds ?? [];
	const runs = kinds.map((item) => item.run).filter((run) => typeof run === 'string');
	const checks = [
		...(binding?.environments ?? []).flatMap((environment) => environment.checks ?? []),
		...(binding?.harness_checks ?? []),
		...kinds.flatMap((item) => item.checks ?? []),
	];
	if (kind === 'final') return runs;
	if (kind === 'gate') return checks;
	return [...checks, ...runs];
}

export const soloRunTemplates = (binding) => (typeof binding?.tests?.unit?.run_file === 'string' ? [binding.tests.unit.run_file] : []);

export function verifiedCall(argv) {
	if (baseName(argv[0]) !== 'node' || baseName(argv[1] ?? '') !== 'run-state.mjs' || argv[2] !== 'verify') return null;
	const separator = argv.indexOf('--', 3);
	if (separator < 0) return null;
	return { command: argv.slice(separator + 1).join(' ') };
}

const WRAPPED_SEGMENT = new RegExp(`^\\s*node\\s+${PLAIN_CHARACTERS}*run-state\\.mjs\\s+verify\\s+(?:gate|final)\\s+--\\s+([\\s\\S]*)$`);

export const mentionsVerifyCall = (segment) => /run-state\.mjs\s+verify\b/.test(segment);

const WHOLE_SINGLE_QUOTED = /^'([^']*)'$/;

export const wrappedCommandText = (segment) => {
	const raw = WRAPPED_SEGMENT.exec(segment);
	const plain = raw === null ? null : plainCommandText(raw[1]);
	return plain?.replace(WHOLE_SINGLE_QUOTED, '$1') ?? null;
};
