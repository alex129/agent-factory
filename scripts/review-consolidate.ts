import { pathToFileURL } from 'node:url';

export function main(_argv: string[], _cwd: string): string {
	throw new Error('not implemented: main');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	main(process.argv.slice(2), process.cwd());
}
