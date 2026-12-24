import fs from 'node:fs';
import path from 'node:path';

const RENAMED_SLOTS = [
	['leader.md', 'orchestrator.md'],
	['leader-plan.md', 'orchestrator-plan.md'],
];
const SLOTS_DIR = 'harness/slots';
export const PREVIOUS_DIR = '.agent-factory/previous';

export function setAsidePath(projectRoot: string, relative: string) {
	const target = path.join(projectRoot, PREVIOUS_DIR, relative);
	fs.rmSync(target, { recursive: true, force: true });
	fs.mkdirSync(path.dirname(target), { recursive: true });
	fs.cpSync(path.join(projectRoot, relative), target, { recursive: true });
	fs.rmSync(path.join(projectRoot, relative), { recursive: true, force: true });
	return `${relative} -> ${PREVIOUS_DIR}/${relative}`;
}

export function migrateRenamedSlots(projectRoot: string) {
	const lines: string[] = [];
	for (const [oldName, newName] of RENAMED_SLOTS) {
		const oldRelative = `${SLOTS_DIR}/${oldName}`;
		if (!fs.existsSync(path.join(projectRoot, oldRelative))) continue;
		const newRelative = `${SLOTS_DIR}/${newName}`;
		if (fs.existsSync(path.join(projectRoot, newRelative))) {
			lines.push(setAsidePath(projectRoot, oldRelative));
		} else {
			fs.renameSync(path.join(projectRoot, oldRelative), path.join(projectRoot, newRelative));
			lines.push(`${oldRelative} -> ${newRelative}`);
		}
	}
	return lines;
}
