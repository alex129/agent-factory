import fs from 'node:fs';
import path from 'node:path';

const INCLUDE_LINE = /^\{\{include:(.*)\}\}$/;
const INCLUDE_NAME = /^[a-z0-9-]+$/;

function includeNameOf(line: string) {
	const match = line.trim().match(INCLUDE_LINE);
	return match ? match[1] : null;
}

function hasIncludeLine(text: string) {
	return text.split('\n').some((line) => includeNameOf(line) !== null);
}

export function resolveRoleIncludes(body: string, readInclude: (name: string) => string) {
	return body
		.split('\n')
		.map((line) => {
			const name = includeNameOf(line);
			if (name === null) return line;
			if (!INCLUDE_NAME.test(name)) throw new Error(`invalid role include name "${name}"`);
			const included = readInclude(name);
			if (hasIncludeLine(included)) throw new Error(`nested include: .agent-factory/core/roles/${name}.md contains an include line`);
			return included.replace(/^\n+/, '').replace(/\s+$/, '');
		})
		.join('\n');
}

export function roleIncludeReader(rolesDir: string) {
	return (name: string) => {
		const file = path.join(rolesDir, `${name}.md`);
		if (!fs.existsSync(file)) throw new Error(`unknown include "${name}": .agent-factory/core/roles/${name}.md does not exist`);
		return fs.readFileSync(file, 'utf8');
	};
}

export function readRoleBody(coreDir: string, role: string) {
	const rolesDir = path.join(coreDir, 'roles');
	return resolveRoleIncludes(fs.readFileSync(path.join(rolesDir, `${role}.md`), 'utf8'), roleIncludeReader(rolesDir));
}
