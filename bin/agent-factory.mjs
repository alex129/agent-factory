#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import {
	cpSync,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { repositoryRoot } from "../hooks/lib/project-root.mjs";
import {
	buildManifest,
	INSTALLED_CORE_DIR,
	writeCoreManifest,
	writeManifest,
} from "../scripts/build.mjs";
import { runChecks } from "../scripts/check.mjs";
import {
	loadProjectBinding,
	migrateProjectBinding,
} from "../scripts/project-binding.mjs";

export const COMMANDS = ["init", "update", "build", "check"];

const PACKAGE_DIR = path.resolve(
	path.dirname(fileURLToPath(import.meta.url)),
	"..",
);
const USAGE = `usage: agent-factory <${COMMANDS.join("|")}> [--from <dir>] [<tag>]`;
const FACTORY_DIR = ".agent-factory";
const BIN_DIR = `${FACTORY_DIR}/bin`;
const VERSION_FILE = `${FACTORY_DIR}/version`;
const PREVIOUS_DIR = `${FACTORY_DIR}/previous`;
const LOCAL_VERSION = "local";
export const CORE_ENTRIES = [
	"roles",
	"providers",
	"hooks",
	"skills",
	"scripts",
	"templates",
	"roles.yaml",
	"defaults.yaml",
];
const DEFAULTS_FILE = "defaults.yaml";
const CORE_README = "README.md";
const NOT_CORE_FILES = ["bundle.mjs", "fixture-project.mjs", "node_modules"];
const TEST_FILE_SUFFIX = ".test.mjs";
const TEMPLATE_DIR = path.join("templates", "project", "harness");
const BINDING_FILE = path.join("harness", "project.yaml");
const PREVIOUS_FILES = ["CLAUDE.md", "AGENTS.md", ".claude", ".codex"];
const SETUP_HINT = "agent-factory init -> open Claude and run /setup";

export function parseArguments(argv) {
	const { values, positionals } = parseArgs({
		args: argv,
		allowPositionals: true,
		options: { from: { type: "string" } },
	});
	const [command, tag] = positionals;
	if (!COMMANDS.includes(command))
		throw new Error(`unknown command ${command ?? "(none)"}; ${USAGE}`);
	return { command, from: values.from, version: tag };
}

function isCoreSource(source) {
	const name = path.basename(source);
	return !name.endsWith(TEST_FILE_SUFFIX) && !NOT_CORE_FILES.includes(name);
}

function packageVersion() {
	return JSON.parse(
		readFileSync(path.join(PACKAGE_DIR, "package.json"), "utf8"),
	).version;
}

function writeCore(source, projectRoot) {
	const coreDir = path.join(projectRoot, INSTALLED_CORE_DIR);
	rmSync(coreDir, { recursive: true, force: true });
	mkdirSync(coreDir, { recursive: true });
	for (const entry of CORE_ENTRIES) {
		cpSync(path.join(source, entry), path.join(coreDir, entry), {
			recursive: true,
			filter: isCoreSource,
		});
	}
	if (existsSync(path.join(source, CORE_README)))
		cpSync(path.join(source, CORE_README), path.join(coreDir, CORE_README));
}

function migrateBinding(source, projectRoot) {
	if (!existsSync(path.join(projectRoot, BINDING_FILE))) return;
	for (const change of migrateProjectBinding(
		projectRoot,
		path.join(source, DEFAULTS_FILE),
	))
		console.log(`${BINDING_FILE}: ${change}`);
}

export async function update({ projectRoot, from, version }) {
	const source = from === undefined ? PACKAGE_DIR : path.resolve(from);
	const binDir = path.join(projectRoot, BIN_DIR);
	writeCore(source, projectRoot);
	rmSync(binDir, { recursive: true, force: true });
	const { bundleEntryPoints } = await import("../scripts/bundle.mjs");
	bundleEntryPoints({ coreDir: source, outDir: binDir });
	writeCoreManifest(projectRoot);
	const resolvedVersion =
		version ?? (from === undefined ? packageVersion() : LOCAL_VERSION);
	writeFileSync(path.join(projectRoot, VERSION_FILE), `${resolvedVersion}\n`);
	console.log(
		`agent-factory update -> ${INSTALLED_CORE_DIR} at ${resolvedVersion}`,
	);
	migrateBinding(source, projectRoot);
}

function keepPreviousFiles(projectRoot) {
	const appsDir = path.join(projectRoot, "apps");
	const appRules = existsSync(appsDir)
		? readdirSync(appsDir).map((app) => path.join("apps", app, "AGENTS.md"))
		: [];
	for (const relative of [...PREVIOUS_FILES, ...appRules]) {
		const origin = path.join(projectRoot, relative);
		if (!existsSync(origin)) continue;
		cpSync(origin, path.join(projectRoot, PREVIOUS_DIR, relative), {
			recursive: true,
		});
		console.log(`${relative} -> ${PREVIOUS_DIR}/${relative}`);
	}
}

function writeTemplate(source, projectRoot) {
	cpSync(path.join(source, TEMPLATE_DIR), path.join(projectRoot, "harness"), {
		recursive: true,
	});
}

function bindingProblem(projectRoot) {
	try {
		loadProjectBinding(projectRoot);
	} catch (error) {
		return error;
	}
	return undefined;
}

function moveHarnessToPrevious(projectRoot) {
	const previous = path.join(projectRoot, PREVIOUS_DIR, "harness");
	rmSync(previous, { recursive: true, force: true });
	mkdirSync(path.dirname(previous), { recursive: true });
	cpSync(path.join(projectRoot, "harness"), previous, { recursive: true });
	rmSync(path.join(projectRoot, "harness"), { recursive: true, force: true });
	console.log(`harness -> ${PREVIOUS_DIR}/harness`);
}

function moveCoreSkillsToPrevious(projectRoot) {
	const projectSkills = path.join(projectRoot, ".agents", "skills");
	if (!existsSync(projectSkills)) return;
	const coreSkills = readdirSync(
		path.join(projectRoot, INSTALLED_CORE_DIR, "skills"),
	);
	for (const name of readdirSync(projectSkills)) {
		if (!coreSkills.includes(name)) continue;
		const target = path.join(
			projectRoot,
			PREVIOUS_DIR,
			".agents",
			"skills",
			name,
		);
		rmSync(target, { recursive: true, force: true });
		mkdirSync(path.dirname(target), { recursive: true });
		cpSync(path.join(projectSkills, name), target, { recursive: true });
		rmSync(path.join(projectSkills, name), { recursive: true, force: true });
		console.log(
			`.agents/skills/${name} -> ${PREVIOUS_DIR}/.agents/skills/${name}`,
		);
	}
}

export function build({ projectRoot }) {
	const manifest = buildManifest(projectRoot);
	writeManifest(projectRoot, manifest);
	console.log(`agent-factory build -> ${manifest.files.length} files written`);
}

export function check({ projectRoot }) {
	const errors = [];
	const ok = runChecks(projectRoot, { error: (line) => errors.push(line) });
	if (!ok) throw new Error(errors.join("\n"));
}

export async function init({ projectRoot, from, version }) {
	const source = from === undefined ? PACKAGE_DIR : path.resolve(from);
	await update({ projectRoot, from, version });
	let writesTemplate = !existsSync(path.join(projectRoot, BINDING_FILE));
	if (!writesTemplate) {
		const error = bindingProblem(projectRoot);
		if (error !== undefined) {
			console.log(error.message);
			moveHarnessToPrevious(projectRoot);
			writesTemplate = true;
		}
	}
	if (writesTemplate) {
		keepPreviousFiles(projectRoot);
		writeTemplate(source, projectRoot);
		migrateBinding(source, projectRoot);
	}
	moveCoreSkillsToPrevious(projectRoot);
	build({ projectRoot });
	if (writesTemplate) console.log(SETUP_HINT);
}

export function repositoryUrl() {
	return JSON.parse(
		readFileSync(path.join(PACKAGE_DIR, "package.json"), "utf8"),
	).repository.url;
}

export function latestTag(url, run) {
	const remote = url.replace(/^git\+/, "");
	const result = run(
		"git",
		["ls-remote", "--tags", "--refs", "--sort=-v:refname", remote, "v*"],
		{ encoding: "utf8", env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } },
	);
	const tag =
		result.status === 0
			? result.stdout
					.split("\n")
					.map((line) => line.match(/refs\/tags\/(v\d+\.\d+\.\d+)$/)?.[1])
					.find(Boolean)
			: undefined;
	if (tag === undefined)
		throw new Error(`cannot read release tags from ${remote}`);
	return tag;
}

function relaunch({ command, tag, cwd, env, run }) {
	const result = run(
		"npx",
		["--yes", `${repositoryUrl()}#${tag}`, command, tag],
		{
			cwd,
			stdio: "inherit",
			env: { ...env, AGENT_FACTORY_TAG: tag },
			shell: process.platform === "win32",
		},
	);
	process.exitCode =
		result.error !== undefined || result.status === null ? 1 : result.status;
}

export async function main(
	argv,
	cwd = process.cwd(),
	{ env = process.env, run = spawnSync } = {},
) {
	const { command, from, version } = parseArguments(argv);
	const projectRoot = repositoryRoot(cwd);
	let tag = version;
	if ((command === "init" || command === "update") && from === undefined) {
		tag ??= latestTag(repositoryUrl(), run);
		if (env.AGENT_FACTORY_TAG !== tag)
			return relaunch({ command, tag, cwd: projectRoot, env, run });
	}
	if (command === "init") return init({ projectRoot, from, version: tag });
	if (command === "update") {
		await update({ projectRoot, from, version: tag });
		build({ projectRoot });
		return check({ projectRoot });
	}
	if (command === "build") return build({ projectRoot });
	return check({ projectRoot });
}

if (
	process.argv[1] !== undefined &&
	import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
	try {
		await main(process.argv.slice(2));
	} catch (error) {
		console.error(`agent-factory: ${error.message}`);
		process.exitCode = 1;
	}
}
