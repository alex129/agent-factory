import { isEntry } from '../hooks/lib/hook-entry.ts';

type Writer = { write(text: string): unknown };

export type RefsContext = { cwd: string; env: NodeJS.ProcessEnv; stdout: Writer; stderr: Writer; timeoutMs?: number };

export async function main(_argv: string[], _context: RefsContext): Promise<number> {
	throw new Error('not implemented: main');
}

if (isEntry(import.meta.url)) {
	main(process.argv.slice(2), { cwd: process.cwd(), env: process.env, stdout: process.stdout, stderr: process.stderr }).then((code) => {
		process.exitCode = code;
	});
}
