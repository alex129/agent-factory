import { createRequire as __createRequire } from 'node:module';
const require = __createRequire(import.meta.url);

// scripts/review-consolidate.ts
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

// hooks/lib/project-root.ts
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
var GIT_TIMEOUT_MS = 2e3;
function gitOutput(cwd, args) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
  try {
    return execFileSync("git", args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: GIT_TIMEOUT_MS }).trim();
  } catch {
    return "";
  }
}
var gitTopLevel = (cwd) => gitOutput(cwd, ["rev-parse", "--show-toplevel"]);
var isNonEmptyString = (value) => typeof value === "string" && value !== "";
function repositoryRoot(cwd) {
  const directory = resolve(isNonEmptyString(cwd) ? cwd : process.cwd());
  return gitTopLevel(directory) || directory;
}

// scripts/review-consolidate/commands.ts
import path2 from "node:path";

// scripts/review-consolidate/model.ts
var CRITICAL = "CRITICAL";
var WARNING = "WARNING";
var CONFIRMED = "CONFIRMED";
var REFUTED = "REFUTED";
var UNPROVEN = "UNPROVEN";
var APPROVED = "APPROVED";
var CHANGES_REQUESTED = "CHANGES_REQUESTED";
var FINDINGS_BLOCK = "json findings";
var VERDICTS_BLOCK = "json verdicts";
var DESIGN_SOURCE_PREFIX = "design_";
var DOUBT_CLAIM_PREFIX = "should be a Doubt";
function fail(message) {
  throw new Error(message);
}
var isText = (value) => typeof value === "string" && value.trim() !== "";
var oneLine = (text) => String(text).replace(/\s+/g, " ").trim();
var idNumber = (id) => Number(id.slice(1));
var byId = (left, right) => idNumber(left.id) - idNumber(right.id);

// scripts/review-consolidate/decide.ts
var VERIFIER_VERDICTS = [CONFIRMED, REFUTED, UNPROVEN];
function ensureLinkedIds(reports, key, known, target) {
  const ids = new Set(known.map((finding) => finding.id));
  for (const report of reports) {
    report.findings.forEach((finding, index) => {
      const id = finding[key];
      if (id !== null && !ids.has(id)) fail(`${report.display}: ${FINDINGS_BLOCK} entry ${index + 1}: ${key}: ${id} is not a finding of ${target}`);
    });
  }
}
function needingVerification(findings) {
  return findings.filter(
    (finding) => finding.prior === null && (finding.severity === CRITICAL || finding.rule === null) && !finding.claim.startsWith(DOUBT_CLAIM_PREFIX) && !finding.sources.every((source) => source.startsWith(DESIGN_SOURCE_PREFIX))
  );
}
function parseOutcomes(entries, ids, round, where) {
  return new Map(
    entries.map((item, index) => {
      const at = `${where}: ${VERDICTS_BLOCK} entry ${index + 1}`;
      const entry = item;
      if (!ids.includes(entry?.id)) fail(`${at}: id: must be a finding id of round ${round}`);
      if (!VERIFIER_VERDICTS.includes(entry.verdict)) fail(`${at}: verdict: must be one of ${VERIFIER_VERDICTS.join(", ")}`);
      if (!isText(entry.reason)) fail(`${at}: reason: must be a non-empty string`);
      return [entry.id, entry];
    })
  );
}
function applyOutcomes(findings, outcomes) {
  const kept = [];
  const rejected = [];
  for (const finding of findings) {
    const outcome = outcomes.get(finding.id);
    if (outcome?.verdict === REFUTED) rejected.push({ finding, reason: outcome.reason });
    else kept.push(outcome?.verdict === UNPROVEN ? { ...finding, severity: WARNING } : finding);
  }
  return { kept, rejected };
}
var verdictFor = (kept) => kept.some((finding) => finding.severity === CRITICAL) ? CHANGES_REQUESTED : APPROVED;
function lensCounts(all, kept) {
  return [...new Set(all.flatMap((finding) => finding.sources))].sort().map((source) => {
    const own = kept.filter((finding) => finding.sources.includes(source));
    const critical = own.filter((finding) => finding.severity === CRITICAL).length;
    return { source, critical, warning: own.length - critical };
  });
}
function reopenedTwice(kept, previous, earlier) {
  const stillPrior = kept.filter((finding) => finding.prior && previous.some((item) => item.id === finding.id && item.prior));
  const reopenedAgain = kept.filter(
    (finding) => finding.reopens && earlier.some((item) => item.id === finding.reopens && (item.reopens || item.prior))
  );
  return [...new Set([...stillPrior, ...reopenedAgain].map((finding) => finding.id))].sort((left, right) => idNumber(left) - idNumber(right));
}
function roundMetricsLines({ round, kept, lenses, outcomes, refuted, verdict, endedAt }) {
  const critical = kept.filter((finding) => finding.severity === CRITICAL).length;
  const confirmed = [...outcomes.values()].filter((outcome) => outcome.verdict === CONFIRMED).length;
  return [
    `round ${round} ${round === 1 ? "first" : "fix"} end ${endedAt}`,
    `round ${round} findings critical=${critical} warning=${kept.length - critical} confirmed=${confirmed} refuted=${refuted}`,
    ...lenses.map((lens) => `round ${round} lens ${lens.source} critical=${lens.critical} warning=${lens.warning}`),
    `verdict ${verdict}`
  ];
}

// scripts/review-consolidate/merge.ts
var MAX_LINE_DISTANCE = 3;
var MIN_CLAIM_SIMILARITY = 0.2;
var WORD = /[\p{L}\p{N}]+/gu;
var claimWords = (claim) => new Set(claim.toLowerCase().match(WORD) ?? []);
function claimSimilarity(left, right) {
  const leftWords = claimWords(left);
  const rightWords = claimWords(right);
  const union = /* @__PURE__ */ new Set([...leftWords, ...rightWords]);
  if (union.size === 0) return 0;
  return [...leftWords].filter((word) => rightWords.has(word)).length / union.size;
}
function isDuplicate(left, right) {
  if (left.prior !== null || right.prior !== null) return left.prior === right.prior;
  if (left.claim.startsWith(DOUBT_CLAIM_PREFIX) !== right.claim.startsWith(DOUBT_CLAIM_PREFIX)) return false;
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
var firstSet = (members, key) => members.find((member) => member[key] !== null)?.[key] ?? null;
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
function mergeFindings(entries, highestId) {
  let lastId = highestId;
  const nextId = () => {
    lastId += 1;
    return `F${lastId}`;
  };
  return groupDuplicates(entries).map((group) => mergeGroup(group, nextId)).sort(byId);
}

// scripts/review-consolidate/render.ts
var FENCE = "```";
var cell = (value) => value === null ? "\u2014" : oneLine(value).replace(/\|/g, "\\|");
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
function listOrNone(entries, line) {
  return entries.length === 0 ? ["None."] : entries.map(line);
}
var summaryLine = (finding) => `- ${finding.id} \u2014 ${finding.file}:${finding.line} \u2014 ${oneLine(finding.claim)}`;
function roundHeader({ change, round }, findings) {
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
function resultContent(target, { kept, rejected, resolved, verdict }) {
  return [
    ...roundHeader(target, kept),
    "### Rejected",
    ...listOrNone(rejected, ({ finding, reason }) => `${summaryLine(finding)} \u2014 reason: ${oneLine(reason)}`),
    "",
    "### Resolved",
    ...listOrNone(resolved, summaryLine),
    "",
    `### Verdict: ${verdict}`,
    ""
  ].join("\n");
}
function checkOutput(result, needed) {
  const described = needed.map(
    (finding) => `${finding.id} ${finding.category} ${finding.file}:${finding.line} \u2014 ${oneLine(finding.claim)} \u2014 repro: ${finding.repro === null ? "none" : oneLine(finding.repro)}
`
  );
  return `${result}
${described.join("")}Needs verification: ${needed.length === 0 ? "none" : needed.map((finding) => finding.id).join(" ")}
`;
}
function metricsLine(lenses, refuted) {
  const tokens = lenses.map(({ source, critical, warning }) => `${source}=critical:${critical},warning:${warning}`);
  return [`Metrics: refuted=${refuted}`, ...tokens].join(" ");
}
function finalizeOutput(result, { kept, verdict, reopened, lenses, refuted }) {
  const described = kept.map(
    (finding) => `${finding.id} ${finding.severity} ${finding.category} ${finding.file}:${finding.line} \u2014 ${oneLine(finding.claim)}
`
  );
  return `${result}
${described.join("")}Verdict: ${verdict}
Reopened twice: ${reopened.join(" ") || "none"}
${metricsLine(lenses, refuted)}
`;
}

// scripts/review-consolidate/store.ts
import fs from "node:fs";
import path from "node:path";

// scripts/run-state/record.ts
var RUNS = ".agent-runs";
var METRICS = `${RUNS}/metrics_none.md`;

// scripts/review-consolidate/blocks.ts
var FENCE2 = "```";
var RESOLUTIONS_BLOCK = "json resolutions";
var SEVERITIES = [CRITICAL, WARNING];
var FINDING_ID = /^F[1-9]\d*$/;
var LINE_BREAK = /\r?\n/;
var isTextOrNull = (value) => value === null || isText(value);
var isFindingIdOrNull = (value) => value === null || typeof value === "string" && FINDING_ID.test(value);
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
function fencedBlocks(text, info) {
  const blocks = [];
  let current = null;
  for (const line of text.split(LINE_BREAK)) {
    const trimmed = line.trim();
    if (current === null) {
      if (trimmed === `${FENCE2}${info}`) current = [];
    } else if (trimmed === FENCE2) {
      blocks.push(current.join("\n"));
      current = null;
    } else {
      current.push(line);
    }
  }
  return current === null ? blocks : [...blocks, null];
}
function parsedJson(block, info, source) {
  try {
    return JSON.parse(block);
  } catch (error) {
    return fail(`${source}: \`${info}\` block is not valid JSON (${error.message})`);
  }
}
function readArrayBlock(text, info, source) {
  const blocks = fencedBlocks(text, info);
  const [block] = blocks;
  if (blocks.length !== 1 || block === null) fail(`${source}: needs exactly one closed \`${info}\` block, found ${blocks.length}`);
  const payload = parsedJson(block, info, source);
  if (!Array.isArray(payload)) fail(`${source}: \`${info}\` block must be a JSON array`);
  return payload;
}
function validateFinding(entry, where) {
  if (entry === null || typeof entry !== "object" || Array.isArray(entry)) fail(`${where}: must be an object`);
  const fields = entry;
  for (const key of Object.keys(fields)) {
    if (!FIELD_RULES.has(key)) fail(`${where}: ${key}: unknown key`);
  }
  for (const [key, [isValid, message]] of FIELD_RULES) {
    if (!Object.hasOwn(fields, key)) fail(`${where}: ${key}: is missing (use null when it does not apply)`);
    if (!isValid(fields[key])) fail(`${where}: ${key}: ${message}`);
  }
  if (fields.prior !== null && fields.reopens !== null) fail(`${where}: reopens: must be null when prior is set`);
  return fields;
}
function parseFindingsReport(text, display) {
  if (fencedBlocks(text, RESOLUTIONS_BLOCK).length > 0) {
    fail(`${display}: a \`${RESOLUTIONS_BLOCK}\` block is not supported; re-emit each open prior finding with "prior"`);
  }
  return readArrayBlock(text, FINDINGS_BLOCK, display).map(
    (entry, index) => validateFinding(entry, `${display}: ${FINDINGS_BLOCK} entry ${index + 1}`)
  );
}

// scripts/review-consolidate/store.ts
var IN_PROGRESS_STATUS = "Status: in progress";
var LISTED_ID = /^- F([1-9]\d*) /gm;
var progressPath = (cwd, name) => path.join(cwd, RUNS, name);
var displayPath = (name) => path.join(RUNS, name);
var resultName = ({ change, round }) => `review_${change}_r${round}.md`;
function readText(absolute, display) {
  if (!fs.existsSync(absolute)) fail(`${display}: file not found`);
  return fs.readFileSync(absolute, "utf8");
}
function readFindingsReport(absolute, display) {
  return parseFindingsReport(readText(absolute, display), display);
}
function readRoundResult(cwd, target) {
  const name = resultName(target);
  const text = readText(progressPath(cwd, name), displayPath(name));
  return { text, findings: readArrayBlock(text, FINDINGS_BLOCK, displayPath(name)) };
}
function earlierResults(cwd, { change, round }) {
  return Array.from({ length: round - 1 }, (_, position) => ({ change, round: position + 1 })).filter((earlier) => fs.existsSync(progressPath(cwd, resultName(earlier)))).map((earlier) => readRoundResult(cwd, earlier));
}
function previousFindings(cwd, { change, round }) {
  const previous = { change, round: round - 1 };
  const missing = round === 1 || !fs.existsSync(progressPath(cwd, resultName(previous)));
  return missing ? [] : readRoundResult(cwd, previous).findings;
}
var earlierFindings = (cwd, target) => earlierResults(cwd, target).flatMap((result) => result.findings);
function highestEarlierId(cwd, target) {
  const ids = earlierResults(cwd, target).flatMap(({ text, findings }) => [
    ...findings.map((finding) => idNumber(finding.id)),
    ...[...text.matchAll(LISTED_ID)].map((match) => Number(match[1]))
  ]);
  return Math.max(0, ...ids);
}
function roundReports(cwd, { change, round }) {
  const prefix = `review_${change}_r${round}_`.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`^${prefix}(reviewer_[a-z0-9-]+|design_[a-z0-9-]+|security)\\.md$`);
  const directory = path.join(cwd, RUNS);
  const names = (fs.existsSync(directory) ? fs.readdirSync(directory) : []).filter((name) => pattern.test(name)).sort();
  if (names.length === 0) {
    fail(
      `${RUNS}: no report review_${change}_r${round}_reviewer_<env>.md, review_${change}_r${round}_design_<env>.md or review_${change}_r${round}_security.md`
    );
  }
  return names.map((name) => ({
    display: displayPath(name),
    source: name.replace(pattern, "$1"),
    findings: readFindingsReport(progressPath(cwd, name), displayPath(name))
  }));
}
function readOutcomes(cwd, { change, round }, ids) {
  const name = `review_${change}_r${round}_verify.md`;
  const absolute = progressPath(cwd, name);
  if (!fs.existsSync(absolute)) return /* @__PURE__ */ new Map();
  const text = fs.readFileSync(absolute, "utf8");
  if (text.split(/\r?\n/, 1)[0].trim() === IN_PROGRESS_STATUS) return /* @__PURE__ */ new Map();
  const where = displayPath(name);
  return parseOutcomes(readArrayBlock(text, VERDICTS_BLOCK, where), ids, round, where);
}
function writeResult(cwd, name, content) {
  fs.writeFileSync(progressPath(cwd, name), content);
}
function appendRoundMetrics(cwd, change, lines) {
  const metrics = progressPath(cwd, `metrics_${change}.md`);
  if (fs.existsSync(metrics)) fs.appendFileSync(metrics, `${lines.join("\n")}
`);
}

// scripts/review-consolidate/commands.ts
function checkReport(cwd, report) {
  readFindingsReport(path2.resolve(cwd, report), report);
  return `ok ${report}
`;
}
function checkRound(cwd, target) {
  const reports = roundReports(cwd, target);
  const previousName = resultName({ ...target, round: target.round - 1 });
  ensureLinkedIds(reports, "prior", previousFindings(cwd, target), previousName);
  ensureLinkedIds(reports, "reopens", earlierFindings(cwd, target), "an earlier round result");
  const entries = reports.flatMap((report) => report.findings.map((finding) => ({ ...finding, source: report.source })));
  const findings = mergeFindings(entries, highestEarlierId(cwd, target));
  const name = resultName(target);
  writeResult(cwd, name, roundHeader(target, findings).join("\n"));
  return checkOutput(displayPath(name), needingVerification(findings));
}
function finalizeRound(cwd, target) {
  const { findings } = readRoundResult(cwd, target);
  const ids = findings.map((finding) => finding.id);
  const outcomes = readOutcomes(cwd, target, ids);
  const { kept, rejected } = applyOutcomes(findings, outcomes);
  const previous = previousFindings(cwd, target);
  const resolved = previous.filter((finding) => !ids.includes(finding.id));
  const verdict = verdictFor(kept);
  const content = resultContent(target, { kept, rejected, resolved, verdict });
  const name = resultName(target);
  writeResult(cwd, name, content);
  writeResult(cwd, `review_${target.change}.md`, content);
  const lenses = lensCounts(findings, kept);
  const endedAt = (/* @__PURE__ */ new Date()).toISOString();
  const summary = { ...target, kept, lenses, outcomes, refuted: rejected.length, verdict, endedAt };
  appendRoundMetrics(cwd, target.change, roundMetricsLines(summary));
  const reopened = reopenedTwice(kept, previous, earlierFindings(cwd, target));
  return finalizeOutput(displayPath(name), { kept, verdict, reopened, lenses, refuted: rejected.length });
}

// scripts/review-consolidate.ts
var CHANGE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
var ROUND_NUMBER = /^[1-9]\d*$/;
var USAGE = "usage: review-consolidate.mjs check <report> | check --change <c> --round <N> | finalize --change <c> --round <N>";
function parseRoundArguments(args) {
  const { change = "", round = "" } = parseArgs({ args, options: { change: { type: "string" }, round: { type: "string" } } }).values;
  if (!CHANGE_NAME.test(change)) fail(`--change <c> is required and must match ${CHANGE_NAME}; ${USAGE}`);
  if (!ROUND_NUMBER.test(round)) fail(`--round <N> is required and must be a positive integer; ${USAGE}`);
  return { change, round: Number(round) };
}
function main(argv, cwd) {
  const [command, ...args] = argv;
  if (command === "check" && args.length === 1 && !args[0].startsWith("--")) return checkReport(cwd, args[0]);
  if (command === "check") return checkRound(cwd, parseRoundArguments(args));
  if (command === "finalize") return finalizeRound(cwd, parseRoundArguments(args));
  return fail(`unknown command ${command ?? "(none)"}; ${USAGE}`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.stdout.write(main(process.argv.slice(2), repositoryRoot(process.cwd())));
  } catch (error) {
    process.stderr.write(`review-consolidate: ${error.message}
`);
    process.exitCode = 1;
  }
}
export {
  main
};
