import path from 'node:path';
import { coreDirOf } from '../build/index.ts';

const PATH_SEPARATOR = '/';

export function coreLayout(repoRoot: string) {
	const coreDir = path.relative(repoRoot, coreDirOf(repoRoot)).split(path.sep).join(PATH_SEPARATOR);
	return {
		skills: path.posix.join(coreDir, 'skills'),
		roles: path.posix.join(coreDir, 'roles'),
		providers: path.posix.join(coreDir, 'providers'),
	};
}

export type CoreLayout = ReturnType<typeof coreLayout>;

export { PATH_SEPARATOR };
