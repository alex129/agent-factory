import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { PROJECT_BINDING_FILE } from './binding-text-reader.mjs';

export const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const RUNTIME_DIR = '.agent-factory';
export const RUNTIME_VERSION_FILE = `${RUNTIME_DIR}/version`;
export const RELEASE_TAG_PREFIX = 'v';
export const PROJECT_RULES_ROOT = 'harness/rules';
const OVERRIDES_ROOT = 'harness/overrides';

const CORE_SKILL_ROOT = 'skills';
const PROJECT_SKILL_ROOT = '.agents/skills';
const CORE_HOOK_ROOT = 'hooks';
const PROJECT_HOOK_ROOT = 'harness/overrides/hooks';
const CORE_CASES_ROOT = 'skill-evals';
const PROJECT_CASES_ROOT = 'harness/skill-evals';
const HOOK_EXTENSION = '.sh';
const CASES_EXTENSION = '.yaml';

export const SOURCE_FOLDERS = {
	core: { skills: CORE_SKILL_ROOT, hooks: CORE_HOOK_ROOT, cases: CORE_CASES_ROOT },
	project: { skills: PROJECT_SKILL_ROOT, hooks: PROJECT_HOOK_ROOT, cases: PROJECT_CASES_ROOT },
};

const LAYER_FILE = 'harness/overrides/layer.yaml';
const LAYER_FIELDS = ['skill_root'];

function readProjectSkillRoot(projectRoot) {
	const file = path.join(projectRoot, LAYER_FILE);
	if (!fs.existsSync(file)) return PROJECT_SKILL_ROOT;
	const layer = parseYaml(fs.readFileSync(file, 'utf8')) ?? {};
	for (const key of Object.keys(layer)) {
		if (!LAYER_FIELDS.includes(key)) throw new Error(`${LAYER_FILE}: "${key}" is not a layer field (allowed: ${LAYER_FIELDS.join(', ')})`);
	}
	if (layer.skill_root === undefined) return PROJECT_SKILL_ROOT;
	if (typeof layer.skill_root !== 'string' || layer.skill_root.trim() === '') {
		throw new Error(`${LAYER_FILE}: "skill_root" must be a non-empty relative path`);
	}
	return layer.skill_root.replace(/\/+$/, '');
}

export function projectLayerPaths(projectRoot) {
	return [PROJECT_BINDING_FILE, `${OVERRIDES_ROOT}/`, `${PROJECT_RULES_ROOT}/`, `${PROJECT_CASES_ROOT}/`, `${readProjectSkillRoot(projectRoot)}/`];
}

export function sourceRoots(projectRoot, coreRoot = PACKAGE_ROOT) {
	return { core: coreRoot, project: projectRoot, projectSkillRoot: readProjectSkillRoot(projectRoot) };
}

export function skillRootOf(roots, origin) {
	return origin === 'project' && roots.projectSkillRoot !== undefined ? roots.projectSkillRoot : SOURCE_FOLDERS[origin].skills;
}

function sortedEntries(absDir) {
	if (!fs.existsSync(absDir)) return [];
	return fs.readdirSync(absDir, { withFileTypes: true }).sort((first, second) => (first.name < second.name ? -1 : Number(first.name > second.name)));
}

function skillsOf(roots, origin) {
	const relRoot = skillRootOf(roots, origin);
	return sortedEntries(path.join(roots[origin], relRoot))
		.filter((entry) => entry.isDirectory())
		.map((entry) => ({
			name: entry.name,
			origin,
			relDir: `${relRoot}/${entry.name}`,
			dir: path.join(roots[origin], relRoot, entry.name),
		}));
}

export function filesWithExtension(root, relDir, extension) {
	return sortedEntries(path.join(root, relDir))
		.filter((entry) => entry.isFile() && entry.name.endsWith(extension))
		.map((entry) => ({
			name: entry.name.slice(0, -extension.length),
			relPath: `${relDir}/${entry.name}`,
			file: path.join(root, relDir, entry.name),
		}));
}

function sourceFiles(roots, origin, folder, extension) {
	return filesWithExtension(roots[origin], SOURCE_FOLDERS[origin][folder], extension).map((entry) => ({ ...entry, origin }));
}

function assertNoCollision(kind, coreEntries, projectEntries, pathOf) {
	for (const projectEntry of projectEntries) {
		const coreEntry = coreEntries.find((entry) => entry.name === projectEntry.name);
		if (coreEntry !== undefined) {
			throw new Error(
				`project ${kind} "${projectEntry.name}" has the name of a core ${kind}: ${pathOf(projectEntry)} and ${pathOf(coreEntry)}`,
			);
		}
	}
}

export function listSkills(roots) {
	const core = skillsOf(roots, 'core');
	const project = skillsOf(roots, 'project');
	assertNoCollision('skill', core, project, (entry) => entry.relDir);
	return [...core, ...project];
}

export function listHooks(roots) {
	const core = sourceFiles(roots, 'core', 'hooks', HOOK_EXTENSION);
	const project = sourceFiles(roots, 'project', 'hooks', HOOK_EXTENSION);
	assertNoCollision('hook', core, project, (entry) => entry.relPath);
	return [...core, ...project];
}

export function assertNoNameCollisions(roots) {
	listSkills(roots);
	listHooks(roots);
}

export function listEvalCases(roots) {
	return [
		...sourceFiles(roots, 'core', 'cases', CASES_EXTENSION),
		...sourceFiles(roots, 'project', 'cases', CASES_EXTENSION),
	];
}
