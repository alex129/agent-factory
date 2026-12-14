#!/usr/bin/env node
import { pathToFileURL } from 'node:url';

export const COMMANDS = ['init', 'update', 'build', 'check'];

export function parseArguments(argv) {
	throw new Error(`parseArguments(${JSON.stringify(argv)}) is not implemented`);
}

export async function init({ projectRoot, from }) {
	throw new Error(`init(${projectRoot}, ${from}) is not implemented`);
}

export async function update({ projectRoot, from, version }) {
	throw new Error(`update(${projectRoot}, ${from}, ${version}) is not implemented`);
}

export function build({ projectRoot }) {
	throw new Error(`build(${projectRoot}) is not implemented`);
}

export function check({ projectRoot }) {
	throw new Error(`check(${projectRoot}) is not implemented`);
}

export async function main(argv, cwd = process.cwd()) {
	throw new Error(`main(${JSON.stringify(argv)}, ${cwd}) is not implemented`);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
	await main(process.argv.slice(2));
}
