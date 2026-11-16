import { createRequire as createRuntimeRequire } from 'node:module';
const require = createRuntimeRequire(import.meta.url);

// scripts/binding-text-reader.mjs
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
var PROJECT_BINDING_FILE = "harness/project.yaml";
var BYTE_ORDER_MARK = "\uFEFF";
var INDENTATION = /^\s*/;
var TRAILING_COMMENT = /\s+#.*$/;
var MAPPING_ENTRY = /^[^'"[{][^:]*:(?:\s|$)/;
var SINGLE_QUOTED = /^'((?:[^']|'')*)'$/;
var DOUBLE_QUOTED = /^"(?:[^"\\]|\\.)*"$/;
var ITEM_LINE = /^(\s*)-(?:\s+(.*))?$/;
var KEY_LINE = /^(\s*)([A-Za-z_][\w-]*):(?:\s+(.*))?$/;
var ITEM_DASH = /^(\s*)-/;
var FLOW_SEQUENCE = /^\[(.*)\]$/;
var BindingShapeError = class extends Error {
};
function readBindingText(repoRoot) {
  const file = path.join(repoRoot, PROJECT_BINDING_FILE);
  if (!existsSync(file)) throw new Error(`${PROJECT_BINDING_FILE} does not exist under ${repoRoot}`);
  return readFileSync(file, "utf8");
}
function bindingLines(text) {
  return text.replace(BYTE_ORDER_MARK, "").split(/\r?\n/);
}
function indentationOf(line) {
  return line.match(INDENTATION)[0].length;
}
function isSkippedLine(line) {
  const trimmed = line.trim();
  return trimmed === "" || trimmed.startsWith("#");
}
function withoutTrailingComment(text) {
  return text.replace(TRAILING_COMMENT, "").trim();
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
  if (plain.startsWith("-") || plain.startsWith("[") || plain.startsWith("{") || MAPPING_ENTRY.test(plain)) {
    throw new BindingShapeError(`line ${lineNumber}`);
  }
  return requireNonEmpty(plain, lineNumber);
}
function parseFlowSequence(body, lineNumber) {
  if (body.trim() === "") return [];
  return body.split(",").map((item) => parseScalar(item, lineNumber));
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
function blockSequenceAfter(section, keyIndex, keyIndentation) {
  const items = [];
  let itemIndentation = null;
  for (const line of section.slice(keyIndex + 1)) {
    if (isSkippedLine(line.text)) continue;
    const item = line.text.match(ITEM_LINE);
    const indentation = indentationOf(line.text);
    if (item === null || indentation < keyIndentation) break;
    if (itemIndentation === null) itemIndentation = indentation;
    if (indentation !== itemIndentation) break;
    if (item[2] === void 0) throw new BindingShapeError(`line ${line.number}`);
    items.push(parseScalar(item[2], line.number));
  }
  return items;
}
function asKeyLine(line) {
  return { ...line, text: line.text.replace(ITEM_DASH, "$1 ") };
}
function sequenceItems(section) {
  const lines = section.filter((line) => !isSkippedLine(line.text));
  if (lines.length === 0) return [];
  const itemIndentation = indentationOf(lines[0].text);
  const items = [];
  for (const line of lines) {
    const indentation = indentationOf(line.text);
    if (indentation < itemIndentation) throw new BindingShapeError(`line ${line.number}`);
    if (indentation === itemIndentation) {
      if (!ITEM_DASH.test(line.text)) throw new BindingShapeError(`line ${line.number}`);
      items.push([asKeyLine(line)]);
      continue;
    }
    items.at(-1).push(line);
  }
  return items;
}
function scalarFieldsAt(lines, fields, ownerLine, optionalFields = []) {
  const keyLines = lines.filter((line) => !isSkippedLine(line.text));
  if (keyLines.length === 0) throw new BindingShapeError(`line ${ownerLine}`);
  const keyIndentation = indentationOf(keyLines[0].text);
  const values = {};
  for (const line of keyLines) {
    if (indentationOf(line.text) !== keyIndentation) continue;
    const key = line.text.match(KEY_LINE);
    if (key === null || !fields.includes(key[2]) && !optionalFields.includes(key[2])) continue;
    if (key[3] === void 0) throw new BindingShapeError(`${key[2]}, line ${line.number}`);
    values[key[2]] = parseScalar(key[3], line.number);
  }
  const missing = fields.find((field) => !(field in values));
  if (missing !== void 0) throw new BindingShapeError(`${missing} missing, line ${ownerLine}`);
  return values;
}
function sequenceItemScalars(text, key, fields) {
  const section = topLevelSectionLines(bindingLines(text), key);
  if (section === null) throw new BindingShapeError(`no ${key} section`);
  return sequenceItems(section).map((item) => scalarFieldsAt(item, fields, item[0].number));
}
function fieldLineAt(lines, field) {
  const keyLines = lines.filter((line) => !isSkippedLine(line.text));
  if (keyLines.length === 0) return null;
  const keyIndentation = indentationOf(keyLines[0].text);
  const keyIndex = lines.findIndex((line) => {
    const key = line.text.match(KEY_LINE);
    return key !== null && key[1].length === keyIndentation && key[2] === field;
  });
  if (keyIndex === -1) return null;
  const raw = lines[keyIndex].text.match(KEY_LINE)[3];
  return { keyIndex, keyIndentation, keyLine: lines[keyIndex], raw, value: withoutTrailingComment(raw ?? "") };
}
function requiredFieldLineAt(lines, field, ownerLine) {
  if (lines.every((line) => isSkippedLine(line.text))) throw new BindingShapeError(`line ${ownerLine}`);
  const fieldLine = fieldLineAt(lines, field);
  if (fieldLine === null) throw new BindingShapeError(`${field} missing, line ${ownerLine}`);
  return fieldLine;
}
function scalarListAt(lines, field, ownerLine) {
  const { keyIndex, keyIndentation, keyLine, value } = requiredFieldLineAt(lines, field, ownerLine);
  if (value === "") return blockSequenceAfter(lines, keyIndex, keyIndentation);
  const flow = value.match(FLOW_SEQUENCE);
  if (flow === null) throw new BindingShapeError(`${field}, line ${keyLine.number}`);
  return parseFlowSequence(flow[1], keyLine.number);
}
function blockAfter(lines, keyIndex, keyIndentation) {
  const block = [];
  for (const line of lines.slice(keyIndex + 1)) {
    const indentation = indentationOf(line.text);
    const sameIndentationItem = indentation === keyIndentation && ITEM_DASH.test(line.text);
    if (!isSkippedLine(line.text) && indentation <= keyIndentation && !sameIndentationItem) break;
    block.push(line);
  }
  return block;
}
function nestedScalarAt(lines, [field, ...rest]) {
  const fieldLine = fieldLineAt(lines, field);
  if (fieldLine === null) return null;
  if (rest.length === 0) return fieldLine.value === "" ? null : parseScalar(fieldLine.raw, fieldLine.keyLine.number);
  return nestedScalarAt(blockAfter(lines, fieldLine.keyIndex, fieldLine.keyIndentation), rest);
}
function sequenceItemScalarLists(text, key, field) {
  const section = topLevelSectionLines(bindingLines(text), key);
  if (section === null) throw new BindingShapeError(`no ${key} section`);
  return sequenceItems(section).map((item) => scalarListAt(item, field, item[0].number));
}
function mappingSection(text, key) {
  const lines = bindingLines(text);
  const section = topLevelSectionLines(lines, key);
  if (section === null) throw new BindingShapeError(`no ${key} section`);
  return { section, ownerLine: lines.findIndex((line) => line.startsWith(`${key}:`)) + 1 };
}
function mappingScalars(text, key, fields) {
  const { section, ownerLine } = mappingSection(text, key);
  return scalarFieldsAt(section, fields, ownerLine);
}
function mappingScalarList(text, key, field) {
  const { section, ownerLine } = mappingSection(text, key);
  return scalarListAt(section, field, ownerLine);
}
function sequenceItemNestedScalars(text, key, path2) {
  const section = topLevelSectionLines(bindingLines(text), key);
  if (section === null) throw new BindingShapeError(`no ${key} section`);
  return sequenceItems(section).map((item) => nestedScalarAt(item, path2));
}
function nestedScalarListAt(lines, [field, ...rest]) {
  const fieldLine = fieldLineAt(lines, field);
  if (fieldLine === null) return [];
  if (rest.length === 0) return scalarListAt(lines, field, fieldLine.keyLine.number);
  return nestedScalarListAt(blockAfter(lines, fieldLine.keyIndex, fieldLine.keyIndentation), rest);
}
function sequenceItemNestedScalarLists(text, key, path2) {
  const section = topLevelSectionLines(bindingLines(text), key);
  if (section === null) throw new BindingShapeError(`no ${key} section`);
  return sequenceItems(section).map((item) => nestedScalarListAt(item, path2));
}
function mappingSequenceItemScalars(text, key, field, fields) {
  return mappingSequenceItemScalarsWithOptional(text, key, field, fields, []);
}
function mappingSequenceItemScalarsWithOptional(text, key, field, fields, optionalFields) {
  const { section, ownerLine } = mappingSection(text, key);
  const { keyIndex, keyIndentation, keyLine, value } = requiredFieldLineAt(section, field, ownerLine);
  if (value !== "") {
    const flow = value.match(FLOW_SEQUENCE);
    if (flow === null || flow[1].trim() !== "") throw new BindingShapeError(`${field}, line ${keyLine.number}`);
    return [];
  }
  return sequenceItems(blockAfter(section, keyIndex, keyIndentation)).map(
    (item) => scalarFieldsAt(item, fields, item[0].number, optionalFields)
  );
}
export {
  BindingShapeError,
  PROJECT_BINDING_FILE,
  bindingLines,
  blockSequenceAfter,
  indentationOf,
  isSkippedLine,
  mappingScalarList,
  mappingScalars,
  mappingSequenceItemScalars,
  mappingSequenceItemScalarsWithOptional,
  parseFlowSequence,
  readBindingText,
  sequenceItemNestedScalarLists,
  sequenceItemNestedScalars,
  sequenceItemScalarLists,
  sequenceItemScalars,
  topLevelSectionLines,
  withoutTrailingComment
};
