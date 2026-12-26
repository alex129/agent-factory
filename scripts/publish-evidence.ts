import { pathToFileURL } from 'node:url';

export function publishEvidence(argv: string[]): number {
	throw new Error(`not implemented: publishEvidence (${argv.length} arguments)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	process.exitCode = publishEvidence(process.argv.slice(2));
}
