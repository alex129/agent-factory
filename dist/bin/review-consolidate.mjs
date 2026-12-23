import { createRequire as __createRequire } from 'node:module';
const require = __createRequire(import.meta.url);

// scripts/review-consolidate.mjs
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

// hooks/lib/project-root.mjs
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
var GIT_ROOT_TIMEOUT_MS = 2e3;
function gitTopLevel(cwd) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
  try {
    const root = execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd,
      env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: GIT_ROOT_TIMEOUT_MS
    }).trim();
    return root || cwd;
  } catch {
    return cwd;
  }
}
var isNonEmptyString = (value) => typeof value === "string" && value !== "";
function repositoryRoot(cwd) {
  return gitTopLevel(resolve(isNonEmptyString(cwd) ? cwd : process.cwd()));
}

// scripts/review-consolidate.mjs
var PROGRESS_DIR = ".agent-runs";
var FENCE = "```";
var FINDINGS_BLOCK = "json findings";
var VERDICTS_BLOCK = "json verdicts";
var RESOLUTIONS_BLOCK = "json resolutions";
var CRITICAL = "CRITICAL";
var WARNING = "WARNING";
var SEVERITIES = [CRITICAL, WARNING];
var CONFIRMED = "CONFIRMED";
var REFUTED = "REFUTED";
var UNPROVEN = "UNPROVEN";
var VERIFIER_VERDICTS = [CONFIRMED, REFUTED, UNPROVEN];
var APPROVED = "APPROVED";
var CHANGES_REQUESTED = "CHANGES_REQUESTED";
var IN_PROGRESS_STATUS = "Status: in progress";
var FINDING_ID = /^F[1-9]\d*$/;
var LISTED_ID = /^- F([1-9]\d*) /gm;
var CHANGE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
var ROUND_NUMBER = /^[1-9]\d*$/;
var REGEX_SPECIAL = /[.*+?^${}()|[\]\\]/g;
var LINE_BREAK = /\r?\n/;
var WORD = /[\p{L}\p{N}]+/gu;
var WHITESPACE = /\s+/g;
var TABLE_PIPE = /\|/g;
var DESIGN_SOURCE_PREFIX = "design_";
var MAX_LINE_DISTANCE = 3;
var MIN_CLAIM_SIMILARITY = 0.2;
var USAGE = "usage: review-consolidate.mjs check <report> | check --change <c> --round <N> | finalize --change <c> --round <N>";
function fail(message) {
  throw new Error(message);
}
function isText(value) {
  return typeof value === "string" && value.trim() !== "";
}
function isTextOrNull(value) {
  return value === null || isText(value);
}
function isFindingIdOrNull(value) {
  return value === null || typeof value === "string" && FINDING_ID.test(value);
}
var FIELD_RULES = /* @__PURE__ */ new Map([
  ["severity", [(value) => SEVERITIES.includes(value), `must be ${SEVERITIES.join(" or ")}`]],
  ["category", [isText, "must be a non-empty string"]],
  ["file", [isText, "must be a non-empty string"]],
  ["line", [(value) => Number.isInteger(value) && value > 0, "must be a positive integer"]],
  ["claim", [isText, "must be a non-empty string"]],
  ["evidence", [isText, "must be a non-empty string"]],
  ["rule", [isTextOrNull, "must be a non-empty string or null"]],
  ["repro", [isTextOrNull, "must be a non-empty string or null"]],
  ["prior", [isFindingIdOrNull, "must be a finding id F<n> or null"]],
  ["reopens", [isFindingIdOrNull, "must be a finding id F<n> or null"]]
]);
function oneLine(text) {
  return String(text).replace(WHITESPACE, " ").trim();
}
function idNumber(id) {
  return Number(id.slice(1));
}
function byId(left, right) {
  return idNumber(left.id) - idNumber(right.id);
}
function progressPath(cwd, name) {
  return path.join(cwd, PROGRESS_DIR, name);
}
function displayPath(name) {
  return path.join(PROGRESS_DIR, name);
}
function resultName(change, round) {
  return `review_${change}_r${round}.md`;
}
function readText(absolute, display) {
  if (!fs.existsSync(absolute)) fail(`${display}: file not found`);
  return fs.readFileSync(absolute, "utf8");
}
function fencedBlocks(text, info) {
  const blocks = [];
  let current = null;
  for (const line of text.split(LINE_BREAK)) {
    const trimmed = line.trim();
    if (current === null) {
      if (trimmed === `${FENCE}${info}`) current = [];
    } else if (trimmed === FENCE) {
      blocks.push(current.join("\n"));
      current = null;
    } else {
      current.push(line);
    }
  }
  return current === null ? blocks : [...blocks, null];
}
function readArrayBlock(text, info, source) {
  const blocks = fencedBlocks(text, info);
  if (blocks.length !== 1 || blocks[0] === null) fail(`${source}: needs exactly one closed \`${info}\` block, found ${blocks.length}`);
  let payload;
  try {
    payload = JSON.parse(blocks[0]);
  } catch (error) {
    fail(`${source}: \`${info}\` block is not valid JSON (${error.message})`);
  }
  if (!Array.isArray(payload)) fail(`${source}: \`${info}\` block must be a JSON array`);
  return payload;
}
function validateFinding(entry, where) {
  if (entry === null || typeof entry !== "object" || Array.isArray(entry)) fail(`${where}: must be an object`);
  for (const key of Object.keys(entry)) {
    if (!FIELD_RULES.has(key)) fail(`${where}: ${key}: unknown key`);
  }
  for (const [key, [isValid, message]] of FIELD_RULES) {
    if (!Object.hasOwn(entry, key)) fail(`${where}: ${key}: is missing (use null when it does not apply)`);
    if (!isValid(entry[key])) fail(`${where}: ${key}: ${message}`);
  }
  if (entry.prior !== null && entry.reopens !== null) fail(`${where}: reopens: must be null when prior is set`);
  return entry;
}
function readFindingsReport(absolute, display) {
  const text = readText(absolute, display);
  if (fencedBlocks(text, RESOLUTIONS_BLOCK).length > 0) {
    fail(`${display}: a \`${RESOLUTIONS_BLOCK}\` block is not supported; re-emit each open prior finding with "prior"`);
  }
  return readArrayBlock(text, FINDINGS_BLOCK, display).map(
    (entry, index) => validateFinding(entry, `${display}: ${FINDINGS_BLOCK} entry ${index + 1}`)
  );
}
function readRoundResult(cwd, change, round) {
  const name = resultName(change, round);
  const text = readText(progressPath(cwd, name), displayPath(name));
  return { text, findings: readArrayBlock(text, FINDINGS_BLOCK, displayPath(name)) };
}
function previousFindings(cwd, change, round) {
  const missing = round === 1 || !fs.existsSync(progressPath(cwd, resultName(change, round - 1)));
  return missing ? [] : readRoundResult(cwd, change, round - 1).findings;
}
function highestEarlierId(cwd, change, round) {
  let highest = 0;
  for (let earlier = 1; earlier < round; earlier += 1) {
    if (!fs.existsSync(progressPath(cwd, resultName(change, earlier)))) continue;
    const { text, findings } = readRoundResult(cwd, change, earlier);
    const listed = [...text.matchAll(LISTED_ID)].map((match) => Number(match[1]));
    highest = Math.max(highest, ...findings.map((finding) => idNumber(finding.id)), ...listed);
  }
  return highest;
}
function roundReports(cwd, change, round) {
  const prefix = `review_${change}_r${round}_`.replace(REGEX_SPECIAL, "\\$&");
  const pattern = new RegExp(`^${prefix}(reviewer_[a-z0-9-]+|design_[a-z0-9-]+|security)\\.md$`);
  const directory = path.join(cwd, PROGRESS_DIR);
  const names = (fs.existsSync(directory) ? fs.readdirSync(directory) : []).filter((name) => pattern.test(name)).sort();
  if (names.length === 0) {
    fail(
      `${PROGRESS_DIR}: no report review_${change}_r${round}_reviewer_<env>.md, review_${change}_r${round}_design_<env>.md or review_${change}_r${round}_security.md`
    );
  }
  return names.map((name) => {
    const source = pattern.exec(name)[1];
    const absolute = progressPath(cwd, name);
    const findings = readFindingsReport(absolute, displayPath(name));
    return { name, source, findings };
  });
}
function ensurePriorsExist(reports, previous, previousName) {
  const ids = new Set(previous.map((finding) => finding.id));
  for (const report of reports) {
    report.findings.forEach((finding, index) => {
      if (finding.prior !== null && !ids.has(finding.prior)) {
        fail(`${displayPath(report.name)}: ${FINDINGS_BLOCK} entry ${index + 1}: prior: ${finding.prior} is not a finding of ${previousName}`);
      }
    });
  }
}
function earlierRoundFindings(cwd, change, round) {
  const rounds = [];
  for (let earlier = 1; earlier < round; earlier += 1) {
    if (fs.existsSync(progressPath(cwd, resultName(change, earlier)))) rounds.push(readRoundResult(cwd, change, earlier).findings);
  }
  return rounds;
}
function ensureReopensExist(reports, earlierRounds) {
  const ids = new Set(earlierRounds.flat().map((finding) => finding.id));
  for (const report of reports) {
    report.findings.forEach((finding, index) => {
      if (finding.reopens !== null && !ids.has(finding.reopens)) {
        fail(
          `${displayPath(report.name)}: ${FINDINGS_BLOCK} entry ${index + 1}: reopens: ${finding.reopens} is not a finding of an earlier round result`
        );
      }
    });
  }
}
function claimWords(claim) {
  return new Set(claim.toLowerCase().match(WORD) ?? []);
}
function claimSimilarity(left, right) {
  const leftWords = claimWords(left);
  const rightWords = claimWords(right);
  const union = /* @__PURE__ */ new Set([...leftWords, ...rightWords]);
  if (union.size === 0) return 0;
  return [...leftWords].filter((word) => rightWords.has(word)).length / union.size;
}
function isDuplicate(left, right) {
  if (left.prior !== null || right.prior !== null) return left.prior === right.prior;
  if (left.source.startsWith(DESIGN_SOURCE_PREFIX) && right.source.startsWith(DESIGN_SOURCE_PREFIX)) return false;
  if (oneLine(left.evidence.toLowerCase()) === oneLine(right.evidence.toLowerCase())) return true;
  return left.file === right.file && Math.abs(left.line - right.line) <= MAX_LINE_DISTANCE && claimSimilarity(left.claim, right.claim) >= MIN_CLAIM_SIMILARITY;
}
function groupDuplicates(entries) {
  const groups = [];
  for (const entry of entries) {
    const group = groups.find((members) => members.every((member) => isDuplicate(member, entry)));
    if (group === void 0) groups.push([entry]);
    else group.push(entry);
  }
  return groups;
}
function firstSet(members, key) {
  return members.find((member) => member[key] !== null)?.[key] ?? null;
}
function mergeGroup(group, nextId) {
  const lead = group.find((member) => member.severity === CRITICAL) ?? group[0];
  const prior = firstSet(group, "prior");
  return {
    id: prior ?? nextId(),
    severity: lead.severity,
    category: lead.category,
    file: lead.file,
    line: lead.line,
    claim: lead.claim,
    evidence: lead.evidence,
    rule: firstSet(group, "rule"),
    repro: firstSet(group, "repro"),
    prior,
    reopens: firstSet(group, "reopens"),
    sources: [...new Set(group.map((member) => member.source))]
  };
}
function cell(value) {
  return value === null ? "\u2014" : oneLine(value).replace(TABLE_PIPE, "\\|");
}
function findingsTable(findings) {
  if (findings.length === 0) return ["None."];
  return [
    "| Id | Severity | Category | Sources | Location | Claim | Rule | Repro test |",
    "|---|---|---|---|---|---|---|---|",
    ...findings.map(
      (finding) => `| ${[finding.id, finding.severity, finding.category, finding.sources.join(", "), `${finding.file}:${finding.line}`, finding.claim, finding.rule, finding.repro].map(cell).join(" | ")} |`
    )
  ];
}
function listOrNone(entries, render) {
  return entries.length === 0 ? ["None."] : entries.map(render);
}
function roundHeader(change, round, findings) {
  return [
    `## Review round ${round}: ${change}`,
    "",
    "### Findings",
    ...findingsTable(findings),
    "",
    `${FENCE}${FINDINGS_BLOCK}`,
    JSON.stringify(findings, null, 2),
    FENCE,
    ""
  ];
}
function runCheckReport(cwd, report) {
  const absolute = path.resolve(cwd, report);
  readFindingsReport(absolute, report);
  return `ok ${report}
`;
}
function runCheckRound(cwd, { change, round }) {
  const reports = roundReports(cwd, change, round);
  const previous = previousFindings(cwd, change, round);
  ensurePriorsExist(reports, previous, resultName(change, round - 1));
  ensureReopensExist(reports, earlierRoundFindings(cwd, change, round));
  let lastId = highestEarlierId(cwd, change, round);
  const nextId = () => {
    lastId += 1;
    return `F${lastId}`;
  };
  const entries = reports.flatMap((report) => report.findings.map((finding) => ({ ...finding, source: report.source })));
  const findings = groupDuplicates(entries).map((group) => mergeGroup(group, nextId)).sort(byId);
  const name = resultName(change, round);
  fs.writeFileSync(progressPath(cwd, name), roundHeader(change, round, findings).join("\n"));
  const needed = findings.filter(
    (finding) => finding.prior === null && (finding.severity === CRITICAL || finding.rule === null) && !finding.sources.every((source) => source.startsWith(DESIGN_SOURCE_PREFIX))
  );
  const described = needed.map(
    (finding) => `${finding.id} ${finding.category} ${finding.file}:${finding.line} \u2014 ${oneLine(finding.claim)} \u2014 repro: ${finding.repro === null ? "none" : oneLine(finding.repro)}
`
  );
  return `${displayPath(name)}
${described.join("")}Needs verification: ${needed.length === 0 ? "none" : needed.map((finding) => finding.id).join(" ")}
`;
}
function readVerdicts(cwd, change, round, ids) {
  const name = `review_${change}_r${round}_verify.md`;
  const absolute = progressPath(cwd, name);
  if (!fs.existsSync(absolute)) return /* @__PURE__ */ new Map();
  const text = fs.readFileSync(absolute, "utf8");
  if (text.split(LINE_BREAK, 1)[0].trim() === IN_PROGRESS_STATUS) return /* @__PURE__ */ new Map();
  const where = displayPath(name);
  return new Map(
    readArrayBlock(text, VERDICTS_BLOCK, where).map((entry, index) => {
      const at = `${where}: ${VERDICTS_BLOCK} entry ${index + 1}`;
      if (!ids.includes(entry?.id)) fail(`${at}: id: must be a finding id of round ${round}`);
      if (!VERIFIER_VERDICTS.includes(entry.verdict)) fail(`${at}: verdict: must be one of ${VERIFIER_VERDICTS.join(", ")}`);
      if (!isText(entry.reason)) fail(`${at}: reason: must be a non-empty string`);
      return [entry.id, entry];
    })
  );
}
function lensCounts(roundFindings, kept) {
  return [...new Set(roundFindings.flatMap((finding) => finding.sources))].sort().map((source) => {
    const own = kept.filter((finding) => finding.sources.includes(source));
    const critical = own.filter((finding) => finding.severity === CRITICAL).length;
    return { source, critical, warning: own.length - critical };
  });
}
function metricsLine(lenses, refutedCount) {
  const tokens = lenses.map(({ source, critical, warning }) => `${source}=critical:${critical},warning:${warning}`);
  return [`Metrics: refuted=${refutedCount}`, ...tokens].join(" ");
}
function appendRoundMetrics(cwd, { change, round }, kept, lenses, verdicts, refutedCount, verdict) {
  const metrics = progressPath(cwd, `metrics_${change}.md`);
  if (!fs.existsSync(metrics)) return;
  const critical = kept.filter((finding) => finding.severity === CRITICAL).length;
  const confirmed = [...verdicts.values()].filter((outcome) => outcome.verdict === CONFIRMED).length;
  fs.appendFileSync(
    metrics,
    [
      `round ${round} ${round === 1 ? "first" : "fix"} end ${(/* @__PURE__ */ new Date()).toISOString()}`,
      `round ${round} findings critical=${critical} warning=${kept.length - critical} confirmed=${confirmed} refuted=${refutedCount}`,
      ...lenses.map((lens) => `round ${round} lens ${lens.source} critical=${lens.critical} warning=${lens.warning}`),
      `verdict ${verdict}`,
      ""
    ].join("\n")
  );
}
function runFinalize(cwd, { change, round }) {
  const roundFindings = readRoundResult(cwd, change, round).findings;
  const roundIds = roundFindings.map((finding) => finding.id);
  const verdicts = readVerdicts(cwd, change, round, roundIds);
  const kept = [];
  const rejected = [];
  for (const finding of roundFindings) {
    const outcome = verdicts.get(finding.id);
    if (outcome?.verdict === REFUTED) rejected.push({ finding, reason: outcome.reason });
    else kept.push(outcome?.verdict === UNPROVEN ? { ...finding, severity: WARNING } : finding);
  }
  const earlier = previousFindings(cwd, change, round);
  const resolved = earlier.filter((finding) => !roundIds.includes(finding.id));
  const verdict = kept.some((finding) => finding.severity === CRITICAL) ? CHANGES_REQUESTED : APPROVED;
  const content = [
    ...roundHeader(change, round, kept),
    "### Rejected",
    ...listOrNone(
      rejected,
      ({ finding, reason }) => `- ${finding.id} \u2014 ${finding.file}:${finding.line} \u2014 ${oneLine(finding.claim)} \u2014 reason: ${oneLine(reason)}`
    ),
    "",
    "### Resolved",
    ...listOrNone(resolved, (finding) => `- ${finding.id} \u2014 ${finding.file}:${finding.line} \u2014 ${oneLine(finding.claim)}`),
    "",
    `### Verdict: ${verdict}`,
    ""
  ].join("\n");
  const name = resultName(change, round);
  fs.writeFileSync(progressPath(cwd, name), content);
  fs.writeFileSync(progressPath(cwd, `review_${change}.md`), content);
  const lenses = lensCounts(roundFindings, kept);
  appendRoundMetrics(cwd, { change, round }, kept, lenses, verdicts, rejected.length, verdict);
  const described = kept.map(
    (finding) => `${finding.id} ${finding.severity} ${finding.category} ${finding.file}:${finding.line} \u2014 ${oneLine(finding.claim)}
`
  );
  const earlierEntries = earlierRoundFindings(cwd, change, round).flat();
  const reopenedTwice = [
    .../* @__PURE__ */ new Set([
      ...kept.filter((finding) => finding.prior && earlier.some((previous) => previous.id === finding.id && previous.prior)).map((finding) => finding.id),
      ...kept.filter(
        (finding) => finding.reopens && earlierEntries.some((previous) => previous.id === finding.reopens && (previous.reopens || previous.prior))
      ).map((finding) => finding.id)
    ])
  ].sort((left, right) => idNumber(left) - idNumber(right));
  return `${displayPath(name)}
${described.join("")}Verdict: ${verdict}
Reopened twice: ${reopenedTwice.join(" ") || "none"}
${metricsLine(lenses, rejected.length)}
`;
}
function parseRoundArguments(args) {
  const { change = "", round = "" } = parseArgs({ args, options: { change: { type: "string" }, round: { type: "string" } } }).values;
  if (!CHANGE_NAME.test(change)) fail(`--change <c> is required and must match ${CHANGE_NAME}; ${USAGE}`);
  if (!ROUND_NUMBER.test(round)) fail(`--round <N> is required and must be a positive integer; ${USAGE}`);
  return { change, round: Number(round) };
}
function main(argv, cwd) {
  const [command, ...args] = argv;
  if (command === "check" && args.length === 1 && !args[0].startsWith("--")) return runCheckReport(cwd, args[0]);
  if (command === "check") return runCheckRound(cwd, parseRoundArguments(args));
  if (command === "finalize") return runFinalize(cwd, parseRoundArguments(args));
  return fail(`unknown command ${command ?? "(none)"}; ${USAGE}`);
}
try {
  process.stdout.write(main(process.argv.slice(2), repositoryRoot(process.cwd())));
} catch (error) {
  process.stderr.write(`review-consolidate: ${error.message}
`);
  process.exitCode = 1;
}
