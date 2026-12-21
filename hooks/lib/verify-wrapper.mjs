import { baseName } from './shell-unwrap.mjs';

const TEMPLATE_PARTS = /(<[^>]*>…?|\s…)/;
const REGEX_SPECIALS = /[.*+?^${}()|[\]\\]/g;

function templatePattern(template) {
	const source = template
		.split(TEMPLATE_PARTS)
		.map((part, index) => {
			if (index % 2 === 0) return part.replace(REGEX_SPECIALS, '\\$&');
			return part.startsWith('<') ? '.+' : '(?: .+)?';
		})
		.join('');
	return new RegExp(`^${source}$`);
}

export const matchesTemplate = (command, templates) => templates.some((template) => templatePattern(template).test(command));

export function declaredTemplates(binding, kind) {
	const kinds = binding?.tests?.kinds ?? [];
	const runs = kinds.map((item) => item.run).filter((run) => typeof run === 'string');
	const checks = [...(binding?.environments ?? []).flatMap((environment) => environment.checks ?? []), ...kinds.flatMap((item) => item.checks ?? [])];
	if (kind === 'final') return runs;
	if (kind === 'gate') return checks;
	return [...checks, ...runs];
}

export function verifiedCall(argv) {
	if (baseName(argv[0]) !== 'node' || baseName(argv[1] ?? '') !== 'run-state.mjs' || argv[2] !== 'verify') return null;
	const separator = argv.indexOf('--', 3);
	if (separator < 0) return null;
	return { command: argv.slice(separator + 1).join(' ') };
}
