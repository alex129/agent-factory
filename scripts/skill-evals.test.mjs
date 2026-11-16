import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadProjectBinding } from './project-binding.mjs';
import {
	buildRoutingColumns,
	DESCRIPTION_TRUNCATED_BY_COMMENT_MESSAGE,
	environmentRowsFromBinding,
	isDescriptionTruncatedByComment,
	loadCasesFiles,
	loadSkillEvalsContext,
	needsCasesFile,
	runSkillEvals,
} from './skill-evals.mjs';

const FIXTURE_FLOOR = 0.8;
const FIXTURE_CEILING = 0.6;

const DOMAINS = {
	'web-forms': ['form', 'validation', 'fields', 'inputs', 'submit'],
	'web-fields': ['form', 'validation', 'fields', 'inputs', 'submit'],
	'web-tables': ['table', 'rows', 'pagination', 'columns', 'sorting'],
	'web-hooks': ['query', 'hooks', 'cache', 'invalidation', 'mutation'],
	'web-ui': ['layout', 'component', 'badge', 'route', 'sidebar'],
	'mobile-hooks': ['refetch', 'resume', 'offline', 'optimistic', 'keys'],
	'mobile-ui': ['safearea', 'header', 'skeleton', 'screen', 'guard'],
	'create-pr': ['pull', 'request', 'reviewers', 'template', 'merge'],
	'create-branch': ['naming', 'checkout', 'conventional', 'ticket', 'prefix'],
};

const OWNED_COLUMNS = {
	web: ['web-forms', 'web-tables', 'web-hooks', 'web-ui'],
	mobile: ['mobile-hooks', 'mobile-ui'],
	session: ['create-pr', 'create-branch'],
};

const roots = [];

after(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function thresholdFailures(result, { floor, ceiling }) {
	const { ranking, collisions } = result;
	const failures = [];
	if (ranking.share < floor) {
		failures.push(`top-3 share ${ranking.share.toFixed(3)} is below the floor ${floor}; missed: ${JSON.stringify(ranking.missesBySkill)}`);
	}
	for (const skill of ranking.skillsWithoutHit) {
		const missed = (ranking.missesBySkill[skill] ?? []).map((miss) => miss.prompt).join(' | ');
		failures.push(`${skill} has no should_trigger prompt in the top 3; missed: ${missed}`);
	}
	for (const pair of collisions.filter((collision) => collision.gated && collision.score >= ceiling)) {
		failures.push(`${pair.a} / ${pair.b} score ${pair.score.toFixed(3)} reaches the ceiling ${ceiling}`);
	}
	return failures;
}

function assertThresholds(result, thresholds) {
	assert.deepEqual(thresholdFailures(result, thresholds), []);
}

function describeKeywords(keywords) {
	return `Covers ${keywords.join(', ')} work`;
}

function casesFor(name, column, columnMembers, suffix = 'for contacts') {
	const siblings = columnMembers.filter((member) => member !== name && DOMAINS[member] !== undefined);
	return {
		skill: name,
		column,
		should_trigger: DOMAINS[name].map((keyword) => ({ prompt: `${keyword} ${suffix}`, why: `${keyword} is covered by ${name}` })),
		should_not_trigger: [0, 1, 2, 3].map((index) => {
			const sibling = siblings[index % siblings.length];
			return { prompt: `${DOMAINS[sibling][index]} for orders`, route_to: sibling, why: `${sibling} owns this work` };
		}),
	};
}

function noneNegatives() {
	return [0, 1, 2, 3].map((index) => ({ prompt: `unrelated request ${index} about weather`, route_to: 'none', why: 'no skill applies' }));
}

function baseSpec() {
	const skills = {};
	for (const [name, keywords] of Object.entries(DOMAINS)) {
		if (name !== 'web-fields') skills[name] = { description: describeKeywords(keywords) };
	}
	skills['emil-design-eng'] = { description: 'Polishes interface details and animation timing decisions' };
	skills['qa-report'] = { description: 'Reports quality assurance findings from manual testing sessions', disable: true };
	skills['openspec-propose'] = { description: 'Proposes a change with artifacts', generatedBy: 'openspec' };
	const cases = {};
	for (const [column, members] of Object.entries(OWNED_COLUMNS)) {
		for (const name of members) cases[name] = casesFor(name, column, members);
	}
	cases['web-forms'].should_not_trigger[0] = {
		prompt: 'polish the animation timing for orders',
		route_to: 'emil-design-eng',
		why: 'design polish is a third-party skill',
	};
	return {
		skills,
		locked: ['emil-design-eng'],
		table: { web: [...OWNED_COLUMNS.web, 'emil-design-eng'], mobile: [...OWNED_COLUMNS.mobile] },
		cases,
	};
}

function skillMarkdown(name, { description, rawDescriptionLines, disable, generatedBy }) {
	const descriptionLines = rawDescriptionLines ?? [`description: ${JSON.stringify(description)}`];
	const lines = ['---', `name: ${name}`, ...descriptionLines];
	if (disable) lines.push('disable-model-invocation: true');
	if (generatedBy) lines.push('metadata:', `  generatedBy: ${JSON.stringify(generatedBy)}`);
	lines.push('---', '', `# ${name}`, '');
	return lines.join('\n');
}

function leaderMarkdown(table) {
	const rows = Object.entries(table).map(
		([environment, members]) => `| ${environment} | \`run ${environment}\` | ${members.map((member) => `\`${member}\``).join(', ')} |`,
	);
	return [
		'# Leader',
		'',
		'## Environment Config',
		'',
		'| Environment | Test command | Skills (load on demand) |',
		'|---|---|---|',
		...rows,
		'',
		'After the table.',
		'',
	].join('\n');
}

function bindingYaml(table) {
	const environments = Object.entries(table).map(([id, members]) => ({
		id,
		label: `${id.charAt(0).toUpperCase()}${id.slice(1)}`,
		skills: [{ topic: 'fixture work', names: [...members] }],
	}));
	return `${JSON.stringify({ environments }, null, 2)}\n`;
}

function writeFixtureFile(root, relativePath, content) {
	const target = join(root, relativePath);
	mkdirSync(dirname(target), { recursive: true });
	writeFileSync(target, content);
}

function writeFixture(spec) {
	const root = mkdtempSync(join(tmpdir(), 'skill-evals-'));
	roots.push(root);
	for (const [name, definition] of Object.entries(spec.skills)) {
		writeFixtureFile(root, `skills/${name}/SKILL.md`, skillMarkdown(name, definition));
	}
	const lockedSkills = Object.fromEntries(spec.locked.map((name) => [name, { source: 'upstream' }]));
	writeFixtureFile(root, 'skills-lock.json', JSON.stringify({ version: 1, skills: lockedSkills }, null, 2));
	writeFixtureFile(root, 'roles/leader.md', leaderMarkdown(spec.table));
	writeFixtureFile(root, 'harness/project.yaml', bindingYaml(spec.bindingTable ?? spec.table));
	for (const [name, cases] of Object.entries(spec.cases)) {
		writeFixtureFile(root, `skill-evals/${name}.yaml`, JSON.stringify(cases, null, 2));
	}
	return root;
}

function runFixture(mutate = () => {}) {
	const spec = baseSpec();
	mutate(spec);
	return runSkillEvals(writeFixture(spec));
}

function casesPath(name) {
	return `skill-evals/${name}.yaml`;
}

function findViolation(result, { file, message }) {
	return result.violations.find((violation) => violation.file === file && violation.message.includes(message));
}

const violationRows = [
	{
		name: 'a missing key fails naming the file and the key',
		file: casesPath('web-forms'),
		message: 'missing top-level key "column"',
		mutate: (spec) => {
			delete spec.cases['web-forms'].column;
		},
	},
	{
		name: 'an unknown top-level key fails naming the file and the key',
		file: casesPath('web-forms'),
		message: 'unknown top-level key "extra"',
		mutate: (spec) => {
			spec.cases['web-forms'].extra = 'value';
		},
	},
	{
		name: 'an empty entry field fails naming the file and the entry',
		file: casesPath('web-forms'),
		message: 'should_trigger[0]: missing or empty field "why"',
		mutate: (spec) => {
			spec.cases['web-forms'].should_trigger[0].why = '   ';
		},
	},
	{
		name: 'an empty column field fails naming the file',
		file: casesPath('web-forms'),
		message: 'empty field "column"',
		mutate: (spec) => {
			spec.cases['web-forms'].column = '';
		},
	},
	{
		name: 'a should_trigger list below the minimum fails naming the file and the minimum',
		file: casesPath('web-forms'),
		message: 'should_trigger has 4 entries; the minimum is 5',
		mutate: (spec) => {
			spec.cases['web-forms'].should_trigger.pop();
		},
	},
	{
		name: 'a should_not_trigger list below the minimum fails naming the file and the minimum',
		file: casesPath('web-forms'),
		message: 'should_not_trigger has 3 entries; the minimum is 4',
		mutate: (spec) => {
			spec.cases['web-forms'].should_not_trigger.pop();
		},
	},
	{
		name: 'a duplicate prompt after normalization fails naming the file and the entry',
		file: casesPath('web-forms'),
		message: 'should_trigger[1]: duplicate prompt',
		mutate: (spec) => {
			const first = spec.cases['web-forms'].should_trigger[0].prompt;
			spec.cases['web-forms'].should_trigger[1].prompt = `  ${first.toUpperCase().replace(' ', '   ')}  `;
		},
	},
	{
		name: 'a skill field that does not match the file name fails naming the file',
		file: casesPath('web-forms'),
		message: 'skill "web-tables" does not match the file name "web-forms"',
		mutate: (spec) => {
			spec.cases['web-forms'].skill = 'web-tables';
		},
	},
	{
		name: 'a declared column that does not list the skill fails naming the file and the column',
		file: casesPath('web-forms'),
		message: 'column "mobile" does not list web-forms',
		mutate: (spec) => {
			spec.cases['web-forms'].column = 'mobile';
		},
	},
	{
		name: 'a route_to across columns fails naming the entry and the column',
		file: casesPath('web-forms'),
		message: 'should_not_trigger[1]: route_to "mobile-hooks" is not a member of column "web"',
		mutate: (spec) => {
			spec.cases['web-forms'].should_not_trigger[1].route_to = 'mobile-hooks';
		},
	},
	{
		name: 'a route_to to the file own skill fails naming the entry',
		file: casesPath('web-forms'),
		message: "should_not_trigger[1]: route_to must not be the file's own skill web-forms",
		mutate: (spec) => {
			spec.cases['web-forms'].should_not_trigger[1].route_to = 'web-forms';
		},
	},
	{
		name: 'a positive prompt shared by two files fails naming both files',
		file: casesPath('web-forms'),
		message: `also appears in should_trigger of ${casesPath('web-tables')}`,
		mutate: (spec) => {
			spec.cases['web-tables'].should_trigger[0].prompt = spec.cases['web-forms'].should_trigger[0].prompt;
		},
	},
	{
		name: 'a prompt routed to one skill but positive for another fails naming both files',
		file: casesPath('web-forms'),
		message: `should_not_trigger[1]: prompt "query for contacts" routes to web-tables but is a should_trigger prompt of ${casesPath('web-hooks')}`,
		mutate: (spec) => {
			spec.cases['web-forms'].should_not_trigger[1] = { prompt: 'query for contacts', route_to: 'web-tables', why: 'contradicts web-hooks' };
		},
	},
	{
		name: 'a should_trigger entry for a disable-model-invocation skill fails naming the file',
		file: casesPath('qa-report'),
		message: 'should_trigger must be empty because qa-report sets disable-model-invocation: true',
		mutate: (spec) => {
			spec.cases['qa-report'] = {
				skill: 'qa-report',
				column: 'session',
				should_trigger: [{ prompt: 'file a defect report for contacts', why: 'reports defects' }],
				should_not_trigger: noneNegatives(),
			};
		},
	},
	{
		name: 'an owned model-invocable skill without cases fails naming the skill',
		file: casesPath('web-tables'),
		message: 'missing cases file for owned, model-invocable skill web-tables',
		mutate: (spec) => {
			delete spec.cases['web-tables'];
		},
	},
	{
		name: 'a cases file for a skill carrying metadata.generatedBy fails as out of scope',
		file: casesPath('openspec-propose'),
		message: 'out of scope: openspec-propose is not owned (generated by openspec)',
		mutate: (spec) => {
			spec.cases['openspec-propose'] = { skill: 'openspec-propose', column: 'session', should_trigger: [], should_not_trigger: noneNegatives() };
		},
	},
	{
		name: 'a cases file for a skill listed in skills-lock.json fails as out of scope',
		file: casesPath('emil-design-eng'),
		message: 'out of scope: emil-design-eng is not owned (listed in skills-lock.json)',
		mutate: (spec) => {
			spec.cases['emil-design-eng'] = { skill: 'emil-design-eng', column: 'web', should_trigger: [], should_not_trigger: noneNegatives() };
		},
	},
	{
		name: 'a cases file without a skill folder fails as an orphan',
		file: casesPath('old-skill'),
		message: 'orphan cases file: no skill folder skills/old-skill',
		mutate: (spec) => {
			spec.cases['old-skill'] = { skill: 'old-skill', column: 'session', should_trigger: [], should_not_trigger: noneNegatives() };
		},
	},
	{
		name: 'a lock entry without a skill folder fails naming the entry',
		file: 'skills-lock.json',
		message: 'vercel-react-native-skills has no skill folder under skills',
		mutate: (spec) => {
			spec.locked.push('vercel-react-native-skills');
		},
	},
];

describe('skill routing evals: violations', () => {
	test('a consistent fixture reports no violations and meets the fixture thresholds', () => {
		const result = runFixture();
		assert.deepEqual(result.violations, []);
		assert.equal(result.ranking.total, 40);
		assert.equal(result.ranking.share, 1);
		assert.deepEqual(result.ranking.skillsWithoutHit, []);
		assertThresholds(result, { floor: FIXTURE_FLOOR, ceiling: FIXTURE_CEILING });
	});

	test('a route_to to a locked third-party skill and a session column route pass', () => {
		const spec = baseSpec();
		assert.equal(spec.cases['web-forms'].should_not_trigger[0].route_to, 'emil-design-eng');
		assert.ok(spec.locked.includes('emil-design-eng'));
		assert.ok(spec.cases['create-pr'].should_not_trigger.some((entry) => entry.route_to === 'create-branch'));
		assert.equal(spec.cases['create-pr'].column, 'session');
		assert.deepEqual(runFixture().violations, []);

		const outsideWebColumn = runFixture((mutated) => {
			mutated.table.web = mutated.table.web.filter((member) => member !== 'emil-design-eng');
		});
		assert.ok(
			findViolation(outsideWebColumn, {
				file: casesPath('web-forms'),
				message: 'should_not_trigger[0]: route_to "emil-design-eng" is not a member of column "web"',
			}),
		);

		const outsideSessionColumn = runFixture((mutated) => {
			const index = mutated.cases['create-pr'].should_not_trigger.findIndex((entry) => entry.route_to === 'create-branch');
			mutated.cases['create-pr'].should_not_trigger[index].route_to = 'web-forms';
		});
		assert.ok(
			findViolation(outsideSessionColumn, {
				file: casesPath('create-pr'),
				message: 'route_to "web-forms" is not a member of column "session"',
			}),
		);
	});

	test('a disable-model-invocation skill with an empty should_trigger list passes', () => {
		const result = runFixture((spec) => {
			spec.cases['qa-report'] = { skill: 'qa-report', column: 'session', should_trigger: [], should_not_trigger: noneNegatives() };
		});
		assert.deepEqual(result.violations, []);
	});

	for (const row of violationRows) {
		test(row.name, () => {
			const result = runFixture(row.mutate);
			assert.ok(findViolation(result, row), `expected "${row.message}" in ${JSON.stringify(result.violations)}`);
			assert.ok(
				result.violations.every((violation) => violation.file === row.file),
				`violations outside ${row.file}: ${JSON.stringify(result.violations)}`,
			);
		});
	}

	test('every violation of a multiply broken fixture is reported in one run', () => {
		const result = runFixture((spec) => {
			delete spec.cases['web-forms'].column;
			spec.cases['web-tables'].extra = 'value';
			spec.locked.push('stale-skill');
		});
		assert.ok(findViolation(result, { file: casesPath('web-forms'), message: 'missing top-level key "column"' }));
		assert.ok(findViolation(result, { file: casesPath('web-tables'), message: 'unknown top-level key "extra"' }));
		assert.ok(findViolation(result, { file: 'skills-lock.json', message: 'stale-skill has no skill folder' }));
	});
});

const TRUNCATING_DESCRIPTION_LINES = ['description: Publishes release notes in the #releases channel. Use it for every release.'];

function truncatedDescriptionFile(name) {
	return `skills/${name}/SKILL.md`;
}

function truncatedDescriptionViolations(result) {
	return result.violations.filter((violation) => violation.message === DESCRIPTION_TRUNCATED_BY_COMMENT_MESSAGE);
}

const predicateRows = [
	{ name: 'a double-quoted description is not truncated', block: 'name: x\ndescription: "Notes in the #releases channel"', expected: false },
	{ name: 'a single-quoted description is not truncated', block: "name: x\ndescription: 'Notes in the #releases channel'", expected: false },
	{ name: 'a folded block scalar is not truncated', block: 'name: x\ndescription: >\n  Notes in the #releases channel', expected: false },
	{ name: 'a literal block scalar is not truncated', block: 'name: x\ndescription: |\n  Notes in the #releases channel', expected: false },
	{
		name: 'a space and hash on a plain continuation line is truncated',
		block: 'name: x\ndescription: Notes in the\n  releases channel #releases here',
		expected: true,
	},
	{ name: 'a space and hash on the first plain line is truncated', block: 'name: x\ndescription: Notes in the #releases channel', expected: true },
	{ name: 'a hash after a letter is not truncated', block: 'name: x\ndescription: C# skill for builds', expected: false },
	{ name: 'a hash inside a word is not truncated', block: 'name: x\ndescription: Handles a#b tokens', expected: false },
	{
		name: 'a nested metadata description with a space and hash is not truncated',
		block: 'name: x\ndescription: Plain text\nmetadata:\n  description: Notes in the #releases channel',
		expected: false,
	},
	{ name: 'a hash in a later top-level key is not truncated', block: 'name: x\ndescription: Plain text\nother: value #comment', expected: false },
	{
		name: 'a full-line comment indented under a plain description is not truncated',
		block: 'name: x\ndescription: Use when x\n  # note',
		expected: false,
	},
	{ name: 'a quoted scalar after a tag is not truncated', block: 'name: x\ndescription: !!str "a #b"', expected: false },
	{ name: 'a quoted scalar after an anchor is not truncated', block: 'name: x\ndescription: &d "a #b"', expected: false },
	{ name: 'a plain scalar after a tag with a space and hash is truncated', block: 'name: x\ndescription: !!str a #b', expected: true },
];

describe('skill routing evals: description truncated by a YAML comment', () => {
	for (const row of predicateRows) {
		test(row.name, () => {
			assert.equal(isDescriptionTruncatedByComment(row.block), row.expected);
		});
	}

	test('an owned skill with an unquoted description containing a space and hash fails naming its SKILL.md', () => {
		const result = runFixture((spec) => {
			spec.skills['web-tables'].rawDescriptionLines = TRUNCATING_DESCRIPTION_LINES;
		});
		const violations = truncatedDescriptionViolations(result);
		assert.equal(violations.length, 1);
		assert.equal(violations[0].file, truncatedDescriptionFile('web-tables'));
		assert.equal(violations[0].message, DESCRIPTION_TRUNCATED_BY_COMMENT_MESSAGE);
	});

	test('an owned skill with a quoted or folded description reports no such violation', () => {
		const result = runFixture((spec) => {
			spec.skills['web-tables'].rawDescriptionLines = ['description: "Publishes notes in the #releases channel"'];
			spec.skills['web-hooks'].rawDescriptionLines = ['description: >', '  Publishes notes in the #releases channel'];
		});
		assert.deepEqual(truncatedDescriptionViolations(result), []);
	});

	test('a skill listed in skills-lock.json with the same description is not checked', () => {
		const result = runFixture((spec) => {
			spec.skills['emil-design-eng'].rawDescriptionLines = TRUNCATING_DESCRIPTION_LINES;
		});
		assert.deepEqual(truncatedDescriptionViolations(result), []);
	});

	test('a skill carrying metadata.generatedBy with the same description is not checked', () => {
		const result = runFixture((spec) => {
			spec.skills['openspec-propose'].rawDescriptionLines = TRUNCATING_DESCRIPTION_LINES;
		});
		assert.deepEqual(truncatedDescriptionViolations(result), []);
	});
});

describe('skill routing evals: routing columns', () => {
	test('a table row becomes a column and its skills leave the session column', () => {
		const result = runFixture((spec) => {
			spec.table.integrations = ['create-pr', 'create-branch'];
			spec.cases['create-pr'].column = 'integrations';
			spec.cases['create-branch'].column = 'integrations';
		});
		assert.deepEqual(result.violations, []);
		const stale = runFixture((spec) => {
			spec.table.integrations = ['create-pr', 'create-branch'];
		});
		assert.ok(findViolation(stale, { file: casesPath('create-pr'), message: 'column "session" does not list create-pr' }));
	});

	test('should build a column from a binding environment that the leader table does not list', () => {
		const result = runFixture((spec) => {
			spec.bindingTable = { ...spec.table, integrations: ['create-pr', 'create-branch'] };
			spec.cases['create-pr'].column = 'integrations';
			spec.cases['create-branch'].column = 'integrations';
		});
		assert.deepEqual(result.violations, []);
	});

	test('should not build a column from a leader table row that the binding does not list', () => {
		const result = runFixture((spec) => {
			spec.bindingTable = { web: [...spec.table.web], mobile: [...spec.table.mobile] };
			spec.table.integrations = ['create-pr', 'create-branch'];
			spec.cases['create-pr'].column = 'integrations';
			spec.cases['create-branch'].column = 'integrations';
		});
		assert.ok(findViolation(result, { file: casesPath('create-pr'), message: 'column "integrations" is not a routing column' }));
	});
});

const BINDING_REPOSITORY_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const GENERATED_LEADER = '.claude/agents/leader.md';
const HARNESS_ROW_SKILLS = ['openspec-audit-proposal', 'openspec-explore', 'openspec-propose'];
const SKILL_NAME = /[a-z0-9-]+/g;

function outcome(run) {
	try {
		return { value: run() };
	} catch (error) {
		return { error: String(error?.message ?? error) };
	}
}

function repositorySkillNames() {
	const skillsRoot = join(BINDING_REPOSITORY_ROOT, 'skills');
	return readdirSync(skillsRoot)
		.filter((name) => statSync(join(skillsRoot, name)).isDirectory())
		.sort();
}

function generatedLeaderRows(skillNames) {
	const lines = readFileSync(join(BINDING_REPOSITORY_ROOT, GENERATED_LEADER), 'utf8').split('\n');
	const start = lines.indexOf('## Environment Config');
	assert.notEqual(start, -1, `${GENERATED_LEADER} has no Environment Config section`);
	const rest = lines.slice(start + 1);
	const end = rest.findIndex((line) => line.startsWith('## '));
	const rows = (end === -1 ? rest : rest.slice(0, end)).filter((line) => line.startsWith('|')).slice(2);
	return rows.map((line) => {
		const cells = line.split('|').map((cell) => cell.trim());
		const skills = new Set((cells[4].match(SKILL_NAME) ?? []).filter((token) => skillNames.includes(token)));
		return { name: cells[1], skills: [...skills].sort() };
	});
}

function normalisedRows(rows) {
	return rows.map((row) => ({ name: row.name, skills: [...row.skills].sort() }));
}

function bindingWithEnvironment(binding, id, skills) {
	const next = structuredClone(binding);
	const [first] = next.environments;
	assert.ok(first, 'the binding has no environment');
	next.environments.push({ ...structuredClone(first), id, label: id, skills: [{ topic: id, names: skills }] });
	return next;
}

function bindingWithIntegrations(binding) {
	return bindingWithEnvironment(binding, 'integrations', ['create-pr']);
}

function expectedRowsFromBinding(binding, skillNames) {
	const declaresHarness = binding.environments.some((environment) => environment.id === 'harness');
	return [
		...binding.environments.map((environment) => ({
			name: environment.id,
			skills: [...new Set(environment.skills.flatMap((topic) => topic.names))].filter((name) => skillNames.includes(name)).sort(),
		})),
		...(declaresHarness ? [] : [{ name: 'harness', skills: HARNESS_ROW_SKILLS }]),
	];
}

describe('skill routing evals: routing columns from the project binding', () => {
	test('should build one row per binding environment with the skills its topics name, then the harness row', () => {
		const skillNames = repositorySkillNames();
		const binding = loadProjectBinding(BINDING_REPOSITORY_ROOT);
		assert.deepEqual(
			outcome(() => normalisedRows(environmentRowsFromBinding(binding, skillNames))),
			{ value: expectedRowsFromBinding(binding, skillNames) },
		);
	});

	test('should list in the generated leader Environment Config table the skills of each binding environment', () => {
		const skillNames = repositorySkillNames();
		assert.deepEqual(generatedLeaderRows(skillNames), expectedRowsFromBinding(loadProjectBinding(BINDING_REPOSITORY_ROOT), skillNames));
	});

	test('should follow a skill moved between binding environments', () => {
		const skillNames = repositorySkillNames();
		const binding = bindingWithEnvironment(loadProjectBinding(BINDING_REPOSITORY_ROOT), 'site', []);
		const [source, target] = binding.environments;
		source.skills = source.skills.map((topic) => ({ ...topic, names: topic.names.filter((name) => name !== 'openspec-explore') }));
		target.skills.push({ topic: 'exploration', names: ['openspec-explore'] });
		const rows = environmentRowsFromBinding(binding, skillNames);
		assert.deepEqual(
			[
				rows.find((row) => row.name === source.id)?.skills.includes('openspec-explore'),
				rows.find((row) => row.name === 'site')?.skills.includes('openspec-explore'),
			],
			[false, true],
		);
	});

	test('should end the rows with the harness row the harness defines', () => {
		assert.deepEqual(
			outcome(() => environmentRowsFromBinding(loadProjectBinding(BINDING_REPOSITORY_ROOT), repositorySkillNames()).at(-1)),
			{ value: { name: 'harness', skills: HARNESS_ROW_SKILLS } },
		);
	});

	test('should build a column for a new binding environment and drop its skills from the session column', () => {
		const skillNames = repositorySkillNames();
		assert.deepEqual(
			outcome(() => {
				const columns = buildRoutingColumns(
					environmentRowsFromBinding(bindingWithIntegrations(loadProjectBinding(BINDING_REPOSITORY_ROOT)), skillNames),
					skillNames,
				);
				return {
					integrationsListsCreatePr: (columns.get('integrations') ?? []).includes('create-pr'),
					sessionListsCreatePr: (columns.get('session') ?? []).includes('create-pr'),
				};
			}),
			{ value: { integrationsListsCreatePr: true, sessionListsCreatePr: false } },
		);
	});
});

const PROCESS_SKILL_WITH_TOKEN = 'task';
const DOMAIN_SKILL_WITH_LITERAL = 'web-literal';
const FIXTURE_TRACKER = 'Zztracker';

function fixtureWithTokenDescriptions() {
	const spec = baseSpec();
	spec.skills[PROCESS_SKILL_WITH_TOKEN] = { description: 'Bootstrap pipeline for {{project:tracker.name}} tasks and their branches' };
	spec.skills[DOMAIN_SKILL_WITH_LITERAL] = { description: 'Renders {{asset}} placeholders in screens' };
	const root = writeFixture(spec);
	const binding = JSON.parse(bindingYaml(spec.table));
	binding.tracker = { name: FIXTURE_TRACKER };
	writeFixtureFile(root, 'harness/project.yaml', `${JSON.stringify(binding, null, 2)}\n`);
	return root;
}

describe('skill routing evals: process skill descriptions rendered from the binding', () => {
	test('should route on the description of a process skill with its binding tokens rendered', () => {
		const skill = loadSkillEvalsContext(fixtureWithTokenDescriptions()).skillsByName.get(PROCESS_SKILL_WITH_TOKEN);
		assert.equal(skill?.description, `Bootstrap pipeline for ${FIXTURE_TRACKER} tasks and their branches`);
	});

	test('should keep the literal braces of a domain skill description', () => {
		const skill = loadSkillEvalsContext(fixtureWithTokenDescriptions()).skillsByName.get(DOMAIN_SKILL_WITH_LITERAL);
		assert.equal(skill?.description, 'Renders {{asset}} placeholders in screens');
	});
});

describe('skill routing evals: core cases rendered from the project binding', () => {
	test('should render the tracker issue prefix of a core cases file from the project binding when the project is not the package', () => {
		const project = mkdtempSync(join(tmpdir(), 'skill-evals-project-'));
		roots.push(project);
		const binding = structuredClone(loadProjectBinding(BINDING_REPOSITORY_ROOT));
		binding.tracker.issue_prefix = 'ZZQ-';
		writeFixtureFile(project, 'harness/project.yaml', `${JSON.stringify(binding, null, 2)}\n`);

		const casesFile = loadSkillEvalsContext(project, BINDING_REPOSITORY_ROOT).casesFiles.find((candidate) => candidate.baseName === 'create-branch');

		assert.equal(casesFile?.data?.should_trigger?.[0]?.prompt, 'Create a git branch for ZZQ-2533.');
	});
});

describe('skill routing evals: ranking', () => {
	test('a skill whose prompts all miss the top 3 fails while the global share stays above the floor', () => {
		const result = runFixture((spec) => {
			const unrelated = ['alpha', 'bravo', 'charlie', 'delta', 'echo'];
			spec.cases['web-hooks'].should_trigger.forEach((entry, index) => {
				entry.prompt = `${unrelated[index]} for contacts`;
			});
		});
		assert.deepEqual(result.violations, []);
		assert.ok(result.ranking.share >= FIXTURE_FLOOR);
		assert.deepEqual(result.ranking.skillsWithoutHit, ['web-hooks']);
		assert.equal(result.ranking.missesBySkill['web-hooks'].length, 5);
		const failures = thresholdFailures(result, { floor: FIXTURE_FLOOR, ceiling: FIXTURE_CEILING });
		assert.equal(failures.length, 1);
		assert.match(failures[0], /web-hooks has no should_trigger prompt in the top 3/);
		assert.match(failures[0], /alpha for contacts/);
		assert.match(failures[0], /echo for contacts/);
	});

	test('a share below the floor fails printing the share, the floor and the missed prompts', () => {
		const result = runFixture((spec) => {
			spec.cases['web-hooks'].should_trigger.forEach((entry, index) => {
				if (index > 0) entry.prompt = `${['alpha', 'bravo', 'charlie', 'delta', 'echo'][index]} for contacts`;
			});
		});
		assert.deepEqual(result.ranking.skillsWithoutHit, []);
		assert.equal(result.ranking.hits, 36);
		assert.equal(result.ranking.share, 0.9);
		const failures = thresholdFailures(result, { floor: 0.95, ceiling: FIXTURE_CEILING });
		assert.equal(failures.length, 1);
		assert.match(failures[0], /top-3 share 0\.900 is below the floor 0\.95/);
		assert.match(failures[0], /bravo for contacts/);
	});

	test('the owner ranking first, second or third counts as a hit', () => {
		const result = runFixture((spec) => {
			spec.skills['web-fields'] = { description: describeKeywords(DOMAINS['web-fields']) };
			spec.table.web.push('web-fields');
			spec.cases['web-fields'] = casesFor('web-fields', 'web', [...OWNED_COLUMNS.web, 'web-fields'], 'inside dialogs');
		});
		assert.equal(result.ranking.share, 1);
		assert.deepEqual(result.ranking.missesBySkill, {});
	});
});

describe('skill routing evals: description collisions', () => {
	test('a gated pair at the ceiling fails naming both skills and the score', () => {
		const result = runFixture((spec) => {
			spec.skills['web-fields'] = { description: describeKeywords(DOMAINS['web-fields']) };
			spec.table.web.push('web-fields');
			spec.cases['web-fields'] = casesFor('web-fields', 'web', [...OWNED_COLUMNS.web, 'web-fields'], 'inside dialogs');
		});
		assert.deepEqual(result.violations, []);
		const [strongest] = result.collisions;
		assert.equal(strongest.a, 'web-fields');
		assert.equal(strongest.b, 'web-forms');
		assert.equal(strongest.column, 'web');
		assert.equal(strongest.gated, true);
		assert.ok(strongest.score >= FIXTURE_CEILING);
		const failures = thresholdFailures(result, { floor: FIXTURE_FLOOR, ceiling: FIXTURE_CEILING });
		assert.equal(failures.length, 1);
		assert.match(failures[0], /web-fields \/ web-forms score 0\.\d{3} reaches the ceiling 0\.6/);
	});

	test('a pair of two non-owned skills above the ceiling is reported and passes', () => {
		const archived = { description: 'Archives a completed change after verifying artifacts and syncing specs', generatedBy: 'openspec' };
		const result = runFixture((spec) => {
			spec.skills['archive-change'] = archived;
			spec.skills['bulk-archive-change'] = archived;
		});
		assert.deepEqual(result.violations, []);
		const pair = result.collisions.find((collision) => collision.a === 'archive-change' && collision.b === 'bulk-archive-change');
		assert.ok(pair);
		assert.equal(pair.column, 'session');
		assert.equal(pair.gated, false);
		assert.ok(pair.score >= FIXTURE_CEILING);
		assertThresholds(result, { floor: FIXTURE_FLOOR, ceiling: FIXTURE_CEILING });
	});

	test('the consistent fixture reports no collision at or above the report threshold', () => {
		assert.deepEqual(runFixture().collisions, []);
	});
});

const TOP3_FLOOR = 1;
const COLLISION_CEILING = 0.65;
const REPOSITORY_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

describe('skill routing evals: repository run', () => {
	const result = runSkillEvals(REPOSITORY_ROOT);

	test('the repository has no violations', () => {
		assert.deepEqual(result.violations, []);
	});

	test('the top-3 share, every skill with positives and the gated pairs meet the calibrated thresholds', (t) => {
		const { ranking, collisions } = result;
		t.diagnostic(`top-3 share ${ranking.hits}/${ranking.total} = ${ranking.share.toFixed(3)} (floor ${TOP3_FLOOR})`);
		for (const collision of collisions) {
			t.diagnostic(
				`collision ${collision.score.toFixed(3)} ${collision.column} ${collision.a} / ${collision.b} (${collision.gated ? 'gated' : 'not gated'}, ceiling ${COLLISION_CEILING})`,
			);
		}
		for (const [skill, misses] of Object.entries(ranking.missesBySkill)) {
			for (const miss of misses) {
				t.diagnostic(`miss ${skill}: ${miss.prompt}`);
			}
		}
		assert.ok(ranking.total > 0);
		assertThresholds(result, { floor: TOP3_FLOOR, ceiling: COLLISION_CEILING });
	});

	test('every skill with a non-empty should_trigger list has at least one hit', () => {
		assert.deepEqual(result.ranking.skillsWithoutHit, []);
	});

	test('the calibration constants sit on the 0.05 grid around the measured values', () => {
		const highestGated = Math.max(0, ...result.collisions.filter((collision) => collision.gated).map((collision) => collision.score));
		assert.ok(highestGated < COLLISION_CEILING);
		assert.ok(Math.round(COLLISION_CEILING * 100) % 5 === 0);
		assert.ok(Math.round(TOP3_FLOOR * 100) % 5 === 0);
	});
});

const REVIEW_SKILL = 'code-review-pr';
const OLD_REVIEW_SKILL = ['code-review', loadProjectBinding(REPOSITORY_ROOT).product.name.toLowerCase()].join('-');

describe('skill routing evals: the renamed pull request review skill', () => {
	test('should load skill-evals/code-review-pr.yaml as the only cases file of the skill when the repository cases are read', () => {
		const casesFiles = loadCasesFiles(REPOSITORY_ROOT);
		assert.deepEqual(
			casesFiles
				.filter((casesFile) => casesFile.data?.skill === REVIEW_SKILL)
				.map((casesFile) => ({ file: casesFile.file, baseName: casesFile.baseName })),
			[{ file: casesPath(REVIEW_SKILL), baseName: REVIEW_SKILL }],
		);
		assert.deepEqual(
			casesFiles
				.filter((casesFile) => casesFile.file.includes(OLD_REVIEW_SKILL) || casesFile.data?.skill === OLD_REVIEW_SKILL)
				.map((casesFile) => casesFile.file),
			[],
		);
	});

	test('should require a cases file for code-review-pr and report no violation in it when the repository is evaluated', () => {
		const context = loadSkillEvalsContext(REPOSITORY_ROOT);
		const skill = context.skillsByName.get(REVIEW_SKILL);
		assert.ok(skill, `${REVIEW_SKILL} is not a loaded skill`);
		assert.equal(skill.declaredName, REVIEW_SKILL);
		assert.equal(needsCasesFile(skill, context.lockedSkillNames), true);
		assert.deepEqual(
			runSkillEvals(REPOSITORY_ROOT).violations.filter(
				(violation) => violation.file === casesPath(REVIEW_SKILL) || violation.message.includes(REVIEW_SKILL),
			),
			[],
		);
	});

	test('should fail naming the file when the review skill cases file keeps the old skill key', () => {
		const result = runFixture((spec) => {
			spec.skills[REVIEW_SKILL] = { description: 'Reviews an open pull request with the review panel and posts one advisory review' };
			spec.cases[REVIEW_SKILL] = { ...casesFor('create-pr', 'session', OWNED_COLUMNS.session), skill: OLD_REVIEW_SKILL };
		});
		assert.ok(
			findViolation(result, { file: casesPath(REVIEW_SKILL), message: `skill "${OLD_REVIEW_SKILL}" does not match the file name "${REVIEW_SKILL}"` }),
			JSON.stringify(result.violations),
		);
	});
});

describe('skill routing evals: determinism', () => {
	test('two runs over the same tree give identical output', () => {
		const spec = baseSpec();
		spec.skills['web-fields'] = { description: describeKeywords(DOMAINS['web-fields']) };
		spec.table.web.push('web-fields');
		spec.cases['web-fields'] = casesFor('web-fields', 'web', [...OWNED_COLUMNS.web, 'web-fields'], 'inside dialogs');
		delete spec.cases['web-tables'].column;
		spec.cases['web-hooks'].should_trigger[0].prompt = 'alpha for contacts';
		const root = writeFixture(spec);
		const first = runSkillEvals(root);
		const second = runSkillEvals(root);
		assert.deepEqual(second, first);
		assert.equal(JSON.stringify(second), JSON.stringify(first));
	});
});
