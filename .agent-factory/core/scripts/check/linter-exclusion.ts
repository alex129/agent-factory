import fs from 'node:fs';
import path from 'node:path';

const ROOT_BIOME_CONFIGS = ['biome.json', 'biome.jsonc', '.biome.json', '.biome.jsonc'];
const EXCLUSION_ENTRY = /"!!?(?:\*\*\/)?\.agent-factory(?:\/\*\*)?"/;

export function linterExclusionNotice(projectRoot: string) {
	const configFile = ROOT_BIOME_CONFIGS.find((file) => fs.existsSync(path.join(projectRoot, file)));
	if (configFile === undefined || EXCLUSION_ENTRY.test(fs.readFileSync(path.join(projectRoot, configFile), 'utf8'))) return undefined;
	return `harness:check notice -> ${configFile} does not exclude .agent-factory, and Biome 2.x stops on the templates in it: add "!.agent-factory" as the last entry of files.includes (with no files.includes: "files": { "includes": ["**", "!.agent-factory"] })`;
}
