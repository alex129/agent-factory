import fs from 'node:fs';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { filesWithExtension, SOURCE_FOLDERS } from './source-roots.mjs';

const OVERRIDES_DIR = 'harness/overrides';
const ROLES_OVERLAY_FILE = `${OVERRIDES_DIR}/roles.yaml`;
const PROVIDERS_DIR = `${OVERRIDES_DIR}/providers`;
const SLOTS_DIR = `${OVERRIDES_DIR}/slots`;
const CORE_PROVIDERS_DIR = 'providers';
const ROLE_OVERLAY_FIELDS = ['skills', 'model_tier', 'effort_tier', 'hooks'];
const ROLE_OVERLAY_LIST_FIELDS = ['skills', 'hooks'];
const PROVIDER_OVERRIDE_FIELDS = ['roles'];
const PROVIDER_ROLE_FIELDS = ['description'];
const SLOT_LINE = /^\{\{slot:([a-z0-9-]+)\}\}$/;
const SLOT_SOURCES = ['roles', 'modes', 'skills', 'instructions.md'];
const YAML_EXTENSION = '.yaml';
const SLOT_EXTENSION = '.md';

function readYamlMapping(projectRoot, relPath) {
	const file = path.join(projectRoot, relPath);
	if (!fs.existsSync(file)) return {};
	const data = parseYaml(fs.readFileSync(file, 'utf8')) ?? {};
	if (typeof data !== 'object' || Array.isArray(data)) throw new Error(`${relPath} must be a mapping`);
	return data;
}

function assertFields(relPath, owner, entry, fields) {
	for (const field of Object.keys(entry)) {
		if (!fields.includes(field)) throw new Error(`${relPath}: "${owner}${field}" is not an override field (allowed: ${fields.join(', ')})`);
	}
}

function roleEntries(relPath, mapping, coreRoles, fields) {
	return Object.entries(mapping).map(([role, entry]) => {
		if (!coreRoles.includes(role)) throw new Error(`${relPath}: "${role}" is not a core role (core roles: ${coreRoles.join(', ')})`);
		const fieldsOfRole = entry ?? {};
		assertFields(relPath, `${role}.`, fieldsOfRole, fields);
		return [role, fieldsOfRole];
	});
}

function assertOverlayHooks(projectRoot, role, hooks) {
	for (const hook of hooks) {
		const hookPath = `${SOURCE_FOLDERS.project.hooks}/${hook}.sh`;
		if (!fs.existsSync(path.join(projectRoot, hookPath))) {
			throw new Error(`${ROLES_OVERLAY_FILE}: "${role}.hooks" lists "${hook}" but ${hookPath} does not exist`);
		}
	}
}

function coreProviderTables(coreRoot) {
	return fs
		.readdirSync(path.join(coreRoot, CORE_PROVIDERS_DIR))
		.filter((name) => name.endsWith(YAML_EXTENSION))
		.sort()
		.map((name) => ({ relPath: `${CORE_PROVIDERS_DIR}/${name}`, provider: parseYaml(fs.readFileSync(path.join(coreRoot, CORE_PROVIDERS_DIR, name), 'utf8')) ?? {} }));
}

function assertOverlayTier(role, field, value, tableKey, providers) {
	if (value === undefined) return;
	for (const { relPath, provider } of providers) {
		const allowed = Object.keys(provider[tableKey] ?? {});
		if (!allowed.includes(value)) {
			throw new Error(`${ROLES_OVERLAY_FILE}: "${role}.${field}" is "${value}", not a key of ${tableKey} in ${relPath} (allowed: ${allowed.join(', ')})`);
		}
	}
}

function loadRolesOverlay(roots, coreRoles) {
	const entries = roleEntries(ROLES_OVERLAY_FILE, readYamlMapping(roots.project, ROLES_OVERLAY_FILE), coreRoles, ROLE_OVERLAY_FIELDS);
	const providers = entries.length === 0 ? [] : coreProviderTables(roots.core);
	for (const [role, entry] of entries) {
		for (const field of ROLE_OVERLAY_LIST_FIELDS) {
			if (entry[field] !== undefined && !Array.isArray(entry[field])) throw new Error(`${ROLES_OVERLAY_FILE}: "${role}.${field}" must be a list`);
		}
		assertOverlayHooks(roots.project, role, entry.hooks ?? []);
		assertOverlayTier(role, 'model_tier', entry.model_tier, 'tiers', providers);
		assertOverlayTier(role, 'effort_tier', entry.effort_tier, 'effort', providers);
	}
	return Object.fromEntries(entries);
}

function loadProviderDescriptions(roots, coreRoles) {
	const descriptions = {};
	for (const { name, relPath } of filesWithExtension(roots.project, PROVIDERS_DIR, YAML_EXTENSION)) {
		if (!fs.existsSync(path.join(roots.core, CORE_PROVIDERS_DIR, `${name}${YAML_EXTENSION}`))) {
			throw new Error(`${relPath}: "${name}" is not a core provider`);
		}
		const mapping = readYamlMapping(roots.project, relPath);
		assertFields(relPath, '', mapping, PROVIDER_OVERRIDE_FIELDS);
		const entries = roleEntries(relPath, mapping.roles ?? {}, coreRoles, PROVIDER_ROLE_FIELDS);
		descriptions[name] = Object.fromEntries(
			entries
				.filter(([, entry]) => entry.description !== undefined)
				.map(([role, entry]) => {
					if (typeof entry.description !== 'string') throw new Error(`${relPath}: "${role}.description" must be a string`);
					return [role, entry.description];
				}),
		);
	}
	return descriptions;
}

function slotSourceFiles(coreRoot) {
	return SLOT_SOURCES.flatMap((source) => {
		const abs = path.join(coreRoot, source);
		if (!fs.existsSync(abs)) return [];
		if (fs.statSync(abs).isFile()) return [abs];
		return fs
			.readdirSync(abs, { recursive: true })
			.map((relative) => path.join(abs, relative))
			.filter((file) => fs.statSync(file).isFile());
	});
}

function slotNameOf(line) {
	return line.trim().match(SLOT_LINE)?.[1];
}

function declaredSlots(coreRoot) {
	const names = new Set();
	for (const file of slotSourceFiles(coreRoot)) {
		for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
			const name = slotNameOf(line);
			if (name !== undefined) names.add(name);
		}
	}
	return names;
}

function loadSlots(roots) {
	const files = filesWithExtension(roots.project, SLOTS_DIR, SLOT_EXTENSION);
	if (files.length === 0) return new Map();
	const declared = declaredSlots(roots.core);
	return new Map(
		files.map(({ name, relPath, file }) => {
			if (!declared.has(name)) throw new Error(`${relPath}: no core source declares the slot line {{slot:${name}}}`);
			return [name, fs.readFileSync(file, 'utf8')];
		}),
	);
}

export function loadOverrides(roots, coreRoles) {
	return {
		roles: loadRolesOverlay(roots, coreRoles),
		descriptions: loadProviderDescriptions(roots, coreRoles),
		slots: loadSlots(roots),
	};
}

export function fillSlots(text, slots) {
	return text
		.split('\n')
		.flatMap((line) => {
			const name = slotNameOf(line);
			if (name === undefined) return [line];
			const filled = (slots.get(name) ?? '').replace(/^\n+/, '').replace(/\s+$/, '');
			return filled === '' ? [] : [filled];
		})
		.join('\n');
}

function overlaidRole(config, entry) {
	return {
		...config,
		...(entry.skills === undefined ? {} : { skills: entry.skills }),
		...(entry.model_tier === undefined ? {} : { tier: entry.model_tier }),
		...(entry.effort_tier === undefined ? {} : { effort: entry.effort_tier }),
		...(entry.hooks === undefined ? {} : { hooks: [...(config.hooks ?? []), ...entry.hooks] }),
	};
}

export function applyRolesOverlay(registry, overlay) {
	const roles = Object.fromEntries(Object.entries(registry.roles).map(([role, config]) => [role, overlaidRole(config, overlay[role] ?? {})]));
	return { ...registry, roles };
}

export function withRoleDescriptions(providerConfig, descriptions) {
	const roles = { ...providerConfig.roles };
	for (const [role, description] of Object.entries(descriptions)) roles[role] = { ...roles[role], description };
	return { ...providerConfig, roles };
}
