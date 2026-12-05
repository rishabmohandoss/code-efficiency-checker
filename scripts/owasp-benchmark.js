#!/usr/bin/env node
// ═══════════════════════════════════════════════════════════════════════════════
// OWASP BENCHMARK HARNESS — scores the security engine against OWASP Benchmark
// (Java v1.2, 2,740 test cases) the same way the official scorecard does:
//   score = True Positive Rate − False Positive Rate, averaged over categories.
//
// Usage:
//   npm run bench:owasp
//   npm run bench:owasp -- --path ~/BenchmarkJava     # use an existing checkout
//   npm run bench:owasp -- --min-score 10             # exit 1 if score < 10%
//   npm run bench:owasp -- --json bench-results.json  # write full per-file results
//   npm run bench:owasp -- --update-site              # refresh the homepage card data
//
// The Benchmark test files are GPL-2.0 and are NOT committed: the first run does a
// sparse git clone into .cache/owasp-benchmark (gitignored) and reuses it afterwards.
// ═══════════════════════════════════════════════════════════════════════════════

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runSecurityAnalysis } from '../src/analysis/security-engine.js';
import { BENCHMARK_CATEGORIES } from '../src/analysis/owasp.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_URL = 'https://github.com/OWASP-Benchmark/BenchmarkJava.git';
const TESTCODE_DIR = 'src/main/java/org/owasp/benchmark/testcode';
const EXPECTED_FILE = 'expectedresults-1.2.csv';
const SITE_DATA = path.join(ROOT, 'src/data/owasp-benchmark.json');

// ── Args ─────────────────────────────────────────────────────────────────────
function parseArgs(argv) {
  const args = { path: null, minScore: null, json: null, updateSite: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--path') args.path = argv[++i];
    else if (a === '--min-score') args.minScore = Number(argv[++i]);
    else if (a === '--json') args.json = argv[++i];
    else if (a === '--update-site') args.updateSite = true;
    else if (a === '-h' || a === '--help') {
      console.log('Usage: node scripts/owasp-benchmark.js [--path DIR] [--min-score N] [--json FILE] [--update-site]');
      process.exit(0);
    } else {
      console.error(`Unknown argument: ${a}`);
      process.exit(2);
    }
  }
  return args;
}

// ── Locate / fetch the Benchmark ─────────────────────────────────────────────
function git(args, cwd) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (r.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed:\n${r.stderr || r.error}`);
  }
  return r.stdout.trim();
}

function ensureBenchmark(customPath) {
  if (customPath) {
    const dir = path.resolve(customPath.replace(/^~(?=$|\/)/, process.env.HOME || '~'));
    if (!fs.existsSync(path.join(dir, EXPECTED_FILE))) {
      throw new Error(`${dir} does not look like a BenchmarkJava checkout (missing ${EXPECTED_FILE})`);
    }
    return dir;
  }

  const dir = path.join(ROOT, '.cache/owasp-benchmark/BenchmarkJava');
  if (!fs.existsSync(path.join(dir, EXPECTED_FILE))) {
    console.log('Downloading OWASP BenchmarkJava test cases (first run only)...');
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    fs.rmSync(dir, { recursive: true, force: true });
    git(['clone', '--quiet', '--depth', '1', '--filter=blob:none', '--sparse', REPO_URL, dir]);
    git(['sparse-checkout', 'set', TESTCODE_DIR], dir);
  }
  return dir;
}

// ── Score ────────────────────────────────────────────────────────────────────
function loadExpected(dir) {
  return fs.readFileSync(path.join(dir, EXPECTED_FILE), 'utf8')
    .split(/\r?\n/)
    .filter(line => line && !line.startsWith('#'))
    .map(line => {
      const [name, category, real, cwe] = line.split(',');
      return { name, category, real: real === 'true', cwe: Number(cwe) };
    });
}

export function scoreBenchmark(dir) {
  const expected = loadExpected(dir);
  const categories = {};
  const files = [];

  for (const test of expected) {
    const file = path.join(dir, TESTCODE_DIR, `${test.name}.java`);
    const code = fs.readFileSync(file, 'utf8');
    const result = runSecurityAnalysis(code, 'java');
    const matching = result.allIssues.filter(issue => issue.cwe === test.cwe);
    const flagged = matching.length > 0;

    const c = categories[test.category] ??= { cwe: test.cwe, tp: 0, fn: 0, fp: 0, tn: 0 };
    if (test.real) flagged ? c.tp++ : c.fn++;
    else flagged ? c.fp++ : c.tn++;

    files.push({
      name: test.name,
      category: test.category,
      real: test.real,
      flagged,
      rules: [...new Set(result.allIssues.map(i => i.id))],
    });
  }

  const rows = Object.entries(categories).sort(([a], [b]) => a.localeCompare(b)).map(([key, c]) => {
    const tpr = c.tp / (c.tp + c.fn || 1);
    const fpr = c.fp / (c.fp + c.tn || 1);
    return {
      key,
      name: BENCHMARK_CATEGORIES[key]?.name || key,
      ...c,
      tpr,
      fpr,
      score: tpr - fpr,
    };
  });

  const avg = k => rows.reduce((s, r) => s + r[k], 0) / rows.length;
  return {
    total: expected.length,
    categories: rows,
    tpr: avg('tpr'),
    fpr: avg('fpr'),
    score: avg('score'),
    files,
  };
}

// ── Report ───────────────────────────────────────────────────────────────────
const pct = n => `${(n * 100).toFixed(1)}%`;

function printReport(report, commit) {
  console.log('\n' + '═'.repeat(78));
  console.log(` OWASP BENCHMARK (Java v1.2) — ${report.total} test cases${commit ? ` @ ${commit.slice(0, 7)}` : ''}`);
  console.log('═'.repeat(78));
  console.log(' Category                   CWE     TP    FN    FP    TN     TPR     FPR   Score');
  console.log(' ' + '─'.repeat(76));
  for (const r of report.categories) {
    console.log(
      ' ' + r.name.padEnd(26) + String(r.cwe).padStart(4) +
      [r.tp, r.fn, r.fp, r.tn].map(n => String(n).padStart(6)).join('') +
      pct(r.tpr).padStart(8) + pct(r.fpr).padStart(8) + pct(r.score).padStart(8)
    );
  }
  console.log(' ' + '─'.repeat(76));
  console.log(` ${'AVERAGE'.padEnd(54)}${pct(report.tpr).padStart(8)}${pct(report.fpr).padStart(8)}${pct(report.score).padStart(8)}`);
  console.log('═'.repeat(78) + '\n');
}

// ── Main ─────────────────────────────────────────────────────────────────────
function main() {
  const args = parseArgs(process.argv.slice(2));
  const dir = ensureBenchmark(args.path);
  let commit = null;
  try { commit = git(['rev-parse', 'HEAD'], dir); } catch { /* not a git checkout */ }

  const report = scoreBenchmark(dir);
  printReport(report, commit);

  const summary = {
    benchmark: 'OWASP Benchmark Java v1.2',
    benchmarkCommit: commit,
    generatedAt: new Date().toISOString().slice(0, 10),
    testCases: report.total,
    tpr: report.tpr,
    fpr: report.fpr,
    score: report.score,
    categories: report.categories,
  };

  if (args.json) {
    fs.writeFileSync(path.resolve(args.json), JSON.stringify({ ...summary, files: report.files }, null, 2));
    console.log(`Full results written to ${args.json}`);
  }
  if (args.updateSite) {
    fs.mkdirSync(path.dirname(SITE_DATA), { recursive: true });
    fs.writeFileSync(SITE_DATA, JSON.stringify(summary, null, 2) + '\n');
    console.log(`Homepage benchmark data updated: ${path.relative(ROOT, SITE_DATA)}`);
  }

  if (args.minScore !== null && report.score * 100 < args.minScore) {
    console.error(`Benchmark score ${pct(report.score)} is below --min-score ${args.minScore}%`);
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
