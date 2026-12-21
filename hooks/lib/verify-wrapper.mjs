import { joinArgv, matchesCommandTemplate, withoutTrailingRedirections } from './command-template.mjs';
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
	const command = argv.slice(separator + 1);
	return { command: command.join(' '), matched: joinArgv(withoutTrailingRedirections(command)) };
}
