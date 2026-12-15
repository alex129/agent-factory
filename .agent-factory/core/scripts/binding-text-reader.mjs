export const PROJECT_BINDING_FILE = 'harness/project.yaml';

const BYTE_ORDER_MARK = '﻿';
const INDENTATION = /^\s*/;
const TRAILING_COMMENT = /\s+#.*$/;
const MAPPING_ENTRY = /^[^'"[{][^:]*:(?:\s|$)/;
const SINGLE_QUOTED = /^'((?:[^']|'')*)'$/;
const DOUBLE_QUOTED = /^"(?:[^"\\]|\\.)*"$/;
const KEY_LINE = /^(\s*)([A-Za-z_][\w-]*):(?:\s+(.*))?$/;

export class BindingShapeError extends Error {}

function bindingLines(text) {
	return text.replace(BYTE_ORDER_MARK, '').split(/\r?\n/);
}

function indentationOf(line) {
	return line.match(INDENTATION)[0].length;
}

function isSkippedLine(line) {
	const trimmed = line.trim();
	return trimmed === '' || trimmed.startsWith('#');
}

function withoutTrailingComment(text) {
	return text.replace(TRAILING_COMMENT, '').trim();
}

function requireNonEmpty(value, lineNumber) {
	if (value.length === 0) throw new BindingShapeError(`line ${lineNumber}`);
	return value;
}

function parseScalar(text, lineNumber) {
	const value = text.trim();
	const singleQuoted = value.match(SINGLE_QUOTED);
	if (singleQuoted !== null) return requireNonEmpty(singleQuoted[1].replaceAll("''", "'"), lineNumber);
	if (DOUBLE_QUOTED.test(value)) return requireNonEmpty(JSON.parse(value), lineNumber);
	const plain = withoutTrailingComment(value);
	if (plain.startsWith('-') || plain.startsWith('[') || plain.startsWith('{') || MAPPING_ENTRY.test(plain)) {
		throw new BindingShapeError(`line ${lineNumber}`);
	}
	return requireNonEmpty(plain, lineNumber);
}

function topLevelSectionLines(lines, key) {
	const sectionLine = new RegExp(`^${key}:\\s*(?:#.*)?$`);
	const start = lines.findIndex((line) => sectionLine.test(line));
	if (start === -1) return null;
	const section = [];
	for (let index = start + 1; index < lines.length; index += 1) {
		const line = lines[index];
		if (!isSkippedLine(line) && indentationOf(line) === 0) break;
		section.push({ text: line, number: index + 1 });
	}
	return section;
}

function scalarFieldsAt(lines, fields, ownerLine) {
	const keyLines = lines.filter((line) => !isSkippedLine(line.text));
	if (keyLines.length === 0) throw new BindingShapeError(`line ${ownerLine}`);
	const keyIndentation = indentationOf(keyLines[0].text);
	const values = {};
	for (const line of keyLines) {
		if (indentationOf(line.text) !== keyIndentation) continue;
		const key = line.text.match(KEY_LINE);
		if (key === null || !fields.includes(key[2])) continue;
		if (key[3] === undefined) throw new BindingShapeError(`${key[2]}, line ${line.number}`);
		values[key[2]] = parseScalar(key[3], line.number);
	}
	const missing = fields.find((field) => !(field in values));
	if (missing !== undefined) throw new BindingShapeError(`${missing} missing, line ${ownerLine}`);
	return values;
}

export function mappingScalars(text, key, fields) {
	const lines = bindingLines(text);
	const section = topLevelSectionLines(lines, key);
	if (section === null) throw new BindingShapeError(`no ${key} section`);
	const ownerLine = lines.findIndex((line) => line.startsWith(`${key}:`)) + 1;
	return scalarFieldsAt(section, fields, ownerLine);
}
