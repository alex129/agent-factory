import fs from 'node:fs';
import path from 'node:path';
import { type Document, isMap, parseDocument, YAMLMap } from 'yaml';
import { PROJECT_BINDING_FILE } from '../binding-text-reader.ts';
import { addMissingDefaults, applyRetiredDefaults, markReportsToTranslate } from './migrate-defaults.ts';
import { dropEmptyGraph, dropEmptyUi } from './migrate-empty-sections.ts';
import { applyRetiredKeys } from './migrate-retired-keys.ts';
import { migrateRoleKeys } from './migrate-roles.ts';
import { convertTestDeclarations } from './migrate-tests.ts';
import { rewriteProjectSources } from './rewrite-sources.ts';

function addLintConfig(doc: Document, lintConfig: string[] | undefined, changes: string[]) {
	if (lintConfig === undefined || !isMap(doc.get('ci')) || doc.hasIn(['ci', 'lint_config'])) return false;
	doc.setIn(['ci', 'lint_config'], lintConfig.length === 0 ? 'none' : lintConfig);
	changes.push('added ci.lint_config');
	return true;
}

function removeRetired(doc: Document, changes: string[]) {
	const renamed = applyRetiredKeys(doc, changes);
	const graph = dropEmptyGraph(doc, changes);
	const ui = dropEmptyUi(doc, changes);
	return renamed || graph || ui;
}

function applyDefaults(doc: Document, defaults: Document, changes: string[]) {
	if (!isMap(doc.contents) || !isMap(defaults.contents)) return false;
	const before = changes.length;
	applyRetiredDefaults(doc, defaults, changes);
	addMissingDefaults(doc, defaults.contents, [], changes);
	markReportsToTranslate(doc, changes, before);
	return changes.length > before;
}

function addHarnessDocs(doc: Document, changes: string[]) {
	if (!isMap(doc.contents) || !doc.hasIn(['tests', 'verification', 'harness']) || doc.has('harness')) return false;
	doc.set('harness', { docs: { path: '.agent-factory/core/', read_in_full: ['README.md'] } });
	changes.push('added harness.docs');
	return true;
}

export function migrateBindingText(bindingText: string, defaultsText: string, lintConfig?: string[]) {
	const doc: Document = parseDocument(bindingText);
	const changes: string[] = [];
	if (doc.errors.length > 0) return { text: bindingText, changes };
	let modified = removeRetired(doc, changes);
	const conversion = convertTestDeclarations(doc, changes);
	modified = conversion !== undefined || modified;
	modified = migrateRoleKeys(doc, changes) || modified;
	const defaults: Document = parseDocument(defaultsText);
	if (doc.contents === null) doc.contents = new YAMLMap();
	modified = addLintConfig(doc, lintConfig, changes) || modified;
	modified = applyDefaults(doc, defaults, changes) || modified;
	modified = addHarnessDocs(doc, changes) || modified;
	return { text: modified ? doc.toString({ lineWidth: 0 }) : bindingText, changes, rewrite: conversion?.rewrite };
}

export function migrateProjectBinding(projectRoot: string, defaultsFile: string, lintConfig?: string[]) {
	const file = path.join(projectRoot, PROJECT_BINDING_FILE);
	const original = fs.readFileSync(file, 'utf8');
	const { text, changes, rewrite } = migrateBindingText(original, fs.readFileSync(defaultsFile, 'utf8'), lintConfig);
	if (text !== original) fs.writeFileSync(file, text);
	if (rewrite !== undefined) rewriteProjectSources(projectRoot, rewrite, changes);
	return changes;
}
