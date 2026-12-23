import { isNonEmptyString } from './project-root.ts';

const SHARED_LONG_OPTIONS: Record<string, string> = {
	backup: 'flag',
	context: 'flag',
	debug: 'flag',
	force: 'flag',
	interactive: 'flag',
	'no-clobber': 'flag',
	'no-target-directory': 'no-target-directory',
	'strip-trailing-slashes': 'flag',
	suffix: 'value',
	'target-directory': 'target-directory',
	update: 'flag',
	verbose: 'flag',
	help: 'flag',
	version: 'flag',
};
const TRANSFER_LONG_OPTIONS: Record<string, Record<string, string>> = {
	cp: {
		...SHARED_LONG_OPTIONS,
		archive: 'recursive',
		recursive: 'recursive',
		'attributes-only': 'flag',
		'copy-contents': 'flag',
		dereference: 'flag',
		link: 'flag',
		'keep-directory-symlink': 'flag',
		'no-dereference': 'flag',
		'no-preserve': 'value',
		'one-file-system': 'flag',
		parents: 'parents',
		preserve: 'flag',
		reflink: 'flag',
		'remove-destination': 'flag',
		sparse: 'value',
		'symbolic-link': 'flag',
	},
	mv: { ...SHARED_LONG_OPTIONS, exchange: 'flag', 'no-copy': 'flag' },
};
const RECURSIVE_LETTERS = new Set(['r', 'R', 'a']);
const VALUE_LETTERS = new Set(['t', 'S']);
const SHORT_CLUSTER = /^-[^-]/;

export type WriteTarget = {
	path: string;
	directories?: string[];
	sources?: string[];
	wholeDirectory?: boolean;
	directory?: boolean;
	recursive?: boolean;
	parents?: boolean;
	pathspec?: boolean;
	noTargetDirectory?: boolean;
};

type Transfer = {
	table: Record<string, string>;
	args: string[];
	operands: string[];
	valued?: string;
	noTargetDirectory: boolean;
	recursive: boolean;
	parents: boolean;
};

function longOption(table: Record<string, string>, name: string) {
	if (Object.hasOwn(table, name)) return [name];
	return Object.keys(table).filter((candidate) => candidate.startsWith(name));
}

function takeLong(state: Transfer, index: number): number {
	const [name, ...assigned] = state.args[index].slice(2).split('=');
	const inline = assigned.length > 0 ? assigned.join('=') : undefined;
	const matches = longOption(state.table, name);
	const kinds = matches.map((match) => state.table[match]);
	if (kinds.includes('no-target-directory')) state.noTargetDirectory = true;
	if (kinds.includes('recursive')) state.recursive = true;
	if (matches.length !== 1) return index;
	const [kind] = kinds;
	if (kind === 'parents') state.parents = true;
	if (kind === 'target-directory') {
		state.valued = inline ?? state.args[index + 1];
		return inline === undefined ? index + 1 : index;
	}
	return kind === 'value' && inline === undefined ? index + 1 : index;
}

function takeShort(state: Transfer, index: number): number {
	const word = state.args[index];
	for (let position = 1; position < word.length; position++) {
		const letter = word[position];
		if (letter === 'T') state.noTargetDirectory = true;
		if (RECURSIVE_LETTERS.has(letter)) state.recursive = true;
		if (!VALUE_LETTERS.has(letter)) continue;
		const attached = word.slice(position + 1);
		const value = attached || state.args[index + 1];
		if (letter === 't') state.valued = value;
		return attached ? index : index + 1;
	}
	return index;
}

function transferOperands(command: string, args: string[]) {
	const state: Transfer = {
		table: TRANSFER_LONG_OPTIONS[command],
		args,
		operands: [],
		noTargetDirectory: false,
		recursive: false,
		parents: false,
	};
	for (let index = 0; index < args.length; index++) {
		const word = args[index];
		if (word === '--') {
			state.operands.push(...args.slice(index + 1));
			break;
		}
		if (word.startsWith('--')) index = takeLong(state, index);
		else if (SHORT_CLUSTER.test(word)) index = takeShort(state, index);
		else state.operands.push(word);
	}
	const { operands, valued, noTargetDirectory, recursive, parents } = state;
	const targetDirectory = valued !== undefined;
	return {
		sources: targetDirectory ? operands : operands.slice(0, -1),
		destination: targetDirectory ? valued : operands.at(-1),
		targetDirectory,
		noTargetDirectory: noTargetDirectory && !targetDirectory,
		recursive,
		parents,
	};
}

export function transferTargets(name: string, args: string[]): WriteTarget[] {
	const { sources, destination, targetDirectory, noTargetDirectory, recursive: parsedRecursive, parents } = transferOperands(name, args);
	const sourceTargets = name === 'mv' ? sources.map((path) => ({ path, wholeDirectory: true })) : [];
	if (!isNonEmptyString(destination)) return sourceTargets;
	const recursive = name === 'cp' && parsedRecursive;
	return [
		...sourceTargets,
		{
			path: destination,
			sources,
			recursive,
			parents: name === 'cp' && parents,
			directory: targetDirectory || (!noTargetDirectory && destination.endsWith('/')),
			noTargetDirectory,
		},
	];
}
