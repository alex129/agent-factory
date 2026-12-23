import { pathToFileURL } from 'node:url';

export type CommandContext = { cwd: string; now: () => Date };

export function next(_args: string[], _context: CommandContext): string {
	throw new Error('not implemented: next');
}

export function panel(_args: string[], _context: CommandContext): string {
	throw new Error('not implemented: panel');
}

export function red(_args: string[], _context: CommandContext): string {
	throw new Error('not implemented: red');
}

export function main(_argv: string[], _context: CommandContext): { code: number; stdout: string; stderr: string } {
	throw new Error('not implemented: main');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	main(process.argv.slice(2), { cwd: process.cwd(), now: () => new Date() });
}
