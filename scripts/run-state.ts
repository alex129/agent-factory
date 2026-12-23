import { pathToFileURL } from 'node:url';

export type CommandContext = { cwd: string; now: () => Date; input?: string };

export function main(_argv: string[], _context: CommandContext): { code: number; stdout: string; stderr: string } {
	throw new Error('not implemented: main');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	main(process.argv.slice(2), { cwd: process.cwd(), now: () => new Date() });
}
