import { pathToFileURL } from 'node:url';
import { repositoryRoot } from '../hooks/lib/project-root.mjs';
import { runChecks } from './check/run-checks.mjs';

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	if (!runChecks(repositoryRoot(process.cwd()))) process.exit(1);
}
