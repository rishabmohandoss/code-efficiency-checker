#!/usr/bin/env node
// ═══════════════════════════════════════════════════════════════════════════════
// REPO SCANNER CLI — run the same engines as the website on a local folder,
// a single file, or a public GitHub repo/file URL.
//
// Usage:
//   npm run scan -- <path | github-url> [options]
//
// Options:
//   --mode performance|security|owasp   (default: security)
//   --format text|json|sarif            (default: text)
//   --out FILE                          write output to FILE instead of stdout
//   --fail-on critical|high|medium|low  exit 1 if any finding is at/above this severity
//   --max-files N                       local scans only (default 500)
//
// Examples:
//   npm run scan -- .
//   npm run scan -- https://github.com/owner/repo --mode owasp
//   npm run scan -- src --format sarif --out results.sarif --fail-on high
// ═══════════════════════════════════════════════════════════════════════════════

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runAnalysis } from '../src/analysis/engine.js';
import { runSecurityAnalysis } from '../src/analysis/security-engine.js';
import { buildOwaspReport, OWASP_TOP_10 } from '../src/analysis/owasp.js';
import { EXT_LANG, MAX_FILE_SIZE } from '../src/config/constants.js';
import { parseGitHubUrl, fetchGitHubFile, analyzeGitHubRepository } from '../src/utils/github.js';

const MODES = ['performance', 'security', 'owasp'];
const FORMATS = ['text', 'json', 'sarif'];
const SEVERITY_RANK = { LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 };
const IGNORED_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'vendor', '__pycache__', '.cache', 'coverage', '.next']);

// ── Args ─────────────────────────────────────────────────────────────────────
export function parseArgs(argv) {
  const args = { target: null, mode: 'security', format: 'text', out: null, failOn: null, maxFiles: 500 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--mode') args.mode = argv[++i];
    else if (a === '--format') args.format = argv[++i];
    else if (a === '--out') args.out = argv[++i];
    else if (a === '--fail-on') args.failOn = String(argv[++i]).toUpperCase();
    else if (a === '--max-files') args.maxFiles = Number(argv[++i]);
    else if (a === '-h' || a === '--help') args.help = true;
    else if (a.startsWith('--')) throw new Error(`Unknown option: ${a}`);
    else if (!args.target) args.target = a;
    else throw new Error(`Unexpected argument: ${a}`);
  }
  if (!MODES.includes(args.mode)) throw new Error(`--mode must be one of: ${MODES.join(', ')}`);
  if (!FORMATS.includes(args.format)) throw new Error(`--format must be one of: ${FORMATS.join(', ')}`);
  if (args.failOn && !SEVERITY_RANK[args.failOn]) throw new Error('--fail-on must be critical, high, medium or low');
  return args;
}

// ── Analysis ─────────────────────────────────────────────────────────────────
const languageFor = file => EXT_LANG[file.split('.').pop().toLowerCase()];

function analyze(code, language, mode) {
  return mode === 'performance' ? runAnalysis(code, language) : runSecurityAnalysis(code, language);
}

/** Normalise both engines' output to a flat finding list. */
function findingsOf(analysis) {
  return analysis.allIssues || analysis.flags || [];
}

function walk(dir, out, maxFiles) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (out.length >= maxFiles) return;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name)) walk(full, out, maxFiles);
    } else if (entry.isFile() && languageFor(entry.name)) {
      out.push(full);
    }
  }
}

export function scanLocal(target, mode, maxFiles = 500) {
  const abs = path.resolve(target);
  const stat = fs.statSync(abs);
  const paths = [];
  if (stat.isDirectory()) walk(abs, paths, maxFiles);
  else paths.push(abs);

  const base = stat.isDirectory() ? abs : path.dirname(abs);
  const results = paths.map(p => {
    const rel = path.relative(base, p) || path.basename(p);
    const size = fs.statSync(p).size;
    if (size > MAX_FILE_SIZE) return { path: rel, error: 'File too large' };
    const language = languageFor(p) || 'javascript';
    return { path: rel, language, analysis: analyze(fs.readFileSync(p, 'utf8'), language, mode) };
  });
  return { name: path.basename(abs), results, truncated: paths.length >= maxFiles };
}

export async function scanGitHub(url, mode) {
  const info = parseGitHubUrl(url);
  if (!info) throw new Error('Invalid GitHub URL');
  if (info.isRepoUrl) {
    const { repoName, results, truncated } = await analyzeGitHubRepository(
      info,
      p => process.stderr.write(`\r  Fetching ${p.current}/${p.total}...`),
      undefined,
      mode
    );
    process.stderr.write('\n');
    return { name: repoName, results, truncated };
  }
  const code = await fetchGitHubFile(info, undefined);
  const language = languageFor(info.path) || 'javascript';
  return { name: `${info.owner}/${info.repo}`, results: [{ path: info.path, language, analysis: analyze(code, language, mode) }], truncated: false };
}

// ── Output ───────────────────────────────────────────────────────────────────
function flatten(scan) {
  return scan.results.flatMap(r => (r.analysis ? findingsOf(r.analysis).map(f => ({ ...f, file: r.path })) : []));
}

function toText(scan, mode) {
  const findings = flatten(scan);
  const lines = [];
  lines.push(`\n${scan.name} — ${mode} scan, ${scan.results.length} file(s)${scan.truncated ? ' (truncated)' : ''}\n`);

  if (mode === 'owasp') {
    const report = buildOwaspReport({ allIssues: findings });
    lines.push('OWASP Top 10 (2021)');
    for (const c of report.categories) {
      const mark = c.status === 'fail' ? 'FAIL' : c.status === 'pass' ? 'pass' : ' -- ';
      const note = c.status === 'uncovered' ? 'not checked by this tool' : `${c.findings.length} finding(s), ${c.rules} rule(s)`;
      lines.push(`  [${mark}] ${c.id} ${c.name.padEnd(44)} ${note}`);
    }
    lines.push('');
  }

  const sorted = [...findings].sort((a, b) => (SEVERITY_RANK[b.severity] || 0) - (SEVERITY_RANK[a.severity] || 0));
  for (const f of sorted) {
    const tag = f.cwe ? ` [CWE-${f.cwe}${f.owasp ? ` / ${f.owasp}` : ''}]` : '';
    lines.push(`  ${String(f.severity).padEnd(8)} ${f.file}${f.line ? `:${f.line}` : ''}  ${f.title}${tag}`);
  }
  for (const r of scan.results.filter(r => r.error)) lines.push(`  ERROR    ${r.path}  ${r.error}`);

  const counts = Object.fromEntries(Object.keys(SEVERITY_RANK).map(s => [s, findings.filter(f => f.severity === s).length]));
  lines.push(`\n${findings.length} finding(s): ${counts.CRITICAL} critical, ${counts.HIGH} high, ${counts.MEDIUM} medium, ${counts.LOW} low\n`);
  return lines.join('\n');
}

function toJson(scan, mode) {
  const findings = flatten(scan);
  return JSON.stringify({
    target: scan.name,
    mode,
    truncated: scan.truncated,
    owasp: mode === 'owasp' ? buildOwaspReport({ allIssues: findings }).categories.map(({ findings: f, ...c }) => ({ ...c, findings: f.length })) : undefined,
    findings: findings.map(({ id, severity, title, file, line, cwe, owasp, message }) => ({ id, severity, title, file, line, cwe, owasp, message })),
    errors: scan.results.filter(r => r.error).map(({ path: p, error }) => ({ path: p, error })),
  }, null, 2);
}

const SARIF_LEVEL = { CRITICAL: 'error', HIGH: 'error', MEDIUM: 'warning', LOW: 'note' };

export function toSarif(scan) {
  const findings = flatten(scan);
  const rules = new Map();
  for (const f of findings) {
    if (rules.has(f.id)) continue;
    const owaspName = OWASP_TOP_10.find(o => o.id === f.owasp)?.name;
    rules.set(f.id, {
      id: f.id,
      name: f.title,
      shortDescription: { text: f.title },
      fullDescription: { text: f.message || f.title },
      help: { text: f.hint || '' },
      properties: {
        tags: [
          ...(f.cwe ? [`external/cwe/cwe-${f.cwe}`] : []),
          ...(f.owasp ? [`owasp-top10-2021/${f.owasp}${owaspName ? ` ${owaspName}` : ''}`] : []),
        ],
      },
    });
  }
  return JSON.stringify({
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [{
      tool: { driver: { name: 'Code Efficiency Checker', informationUri: 'https://code-efficiency-checker.vercel.app/', rules: [...rules.values()] } },
      results: findings.map(f => ({
        ruleId: f.id,
        level: SARIF_LEVEL[f.severity] || 'warning',
        message: { text: f.message || f.title },
        locations: [{
          physicalLocation: {
            artifactLocation: { uri: f.file.split(path.sep).join('/') },
            ...(f.line ? { region: { startLine: f.line } } : {}),
          },
        }],
      })),
    }],
  }, null, 2);
}

// ── Main ─────────────────────────────────────────────────────────────────────
async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.target) {
    console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 20).map(l => l.replace(/^\/\/ ?/, '')).join('\n'));
    process.exit(args.help ? 0 : 2);
  }

  const isUrl = /github\.com\//.test(args.target);
  const scan = isUrl ? await scanGitHub(args.target, args.mode) : scanLocal(args.target, args.mode, args.maxFiles);

  const output = args.format === 'json' ? toJson(scan, args.mode)
    : args.format === 'sarif' ? toSarif(scan)
    : toText(scan, args.mode);

  if (args.out) {
    fs.writeFileSync(args.out, output);
    console.error(`Wrote ${args.format} report to ${args.out}`);
  } else {
    console.log(output);
  }

  if (args.failOn) {
    const threshold = SEVERITY_RANK[args.failOn];
    const failing = flatten(scan).filter(f => (SEVERITY_RANK[f.severity] || 0) >= threshold);
    if (failing.length) {
      console.error(`${failing.length} finding(s) at or above ${args.failOn}`);
      process.exit(1);
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(err => {
    console.error(err.message);
    process.exit(1);
  });
}
