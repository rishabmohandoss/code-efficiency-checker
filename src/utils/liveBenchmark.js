// ═══════════════════════════════════════════════════════════════════════════════
// LIVE OWASP BENCHMARK RUN — downloads the official Benchmark test cases from
// GitHub into the browser and scores the security engine on them, reporting
// progress as it goes. Nothing is uploaded; the files are only read.
// The Benchmark is pinned to the commit used by `npm run bench:owasp`.
// ═══════════════════════════════════════════════════════════════════════════════

import { runSecurityAnalysis } from '../analysis/security-engine.js';
import { BENCHMARK_CATEGORIES } from '../analysis/owasp.js';
import { fetchWithTimeout } from './github.js';
import benchmark from '../data/owasp-benchmark.json';

const RAW = `https://raw.githubusercontent.com/OWASP-Benchmark/BenchmarkJava/${benchmark.benchmarkCommit}`;
const TESTCODE = 'src/main/java/org/owasp/benchmark/testcode';

export function emptyCounts() {
  return Object.fromEntries(Object.entries(BENCHMARK_CATEGORIES).map(([key, c]) => [
    key, { key, name: c.name, cwe: c.cwe, tp: 0, fn: 0, fp: 0, tn: 0, total: 0, done: 0 },
  ]));
}

/** Add rates and score to category counts; average over categories. */
export function scoreCounts(counts) {
  const categories = Object.values(counts).map(c => {
    const tpr = c.tp + c.fn ? c.tp / (c.tp + c.fn) : 0;
    const fpr = c.fp + c.tn ? c.fp / (c.fp + c.tn) : 0;
    return { ...c, tpr, fpr, score: tpr - fpr };
  });
  const avg = k => categories.reduce((s, c) => s + c[k], 0) / categories.length;
  return { categories, tpr: avg('tpr'), fpr: avg('fpr'), score: avg('score') };
}

async function fetchText(url, signal, attempts = 3) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetchWithTimeout(url, signal, 20000);
      if (res.ok) return await res.text();
      lastErr = new Error(`HTTP ${res.status}`);
      if (res.status !== 429 && res.status < 500) break;
    } catch (err) {
      if (err.name === 'AbortError') throw err;
      lastErr = err;
    }
    await new Promise(r => setTimeout(r, 500 * (i + 1)));
  }
  throw lastErr;
}

/**
 * Run the full Benchmark.
 * @param {{ signal?: AbortSignal, concurrency?: number,
 *           onProgress?: (p: { phase: string, done: number, total: number, current?: string, counts: object, errors: number }) => void }} opts
 * @returns {Promise<{ total, errors, seconds, tpr, fpr, score, categories }>}
 */
export async function runLiveBenchmark({ signal, concurrency = 16, onProgress } = {}) {
  const started = performance.now();
  const counts = emptyCounts();
  const report = (extra) => onProgress && onProgress({ counts, errors, ...extra });
  let errors = 0;

  report({ phase: 'download', done: 0, total: 0 });
  const csv = await fetchText(`${RAW}/expectedresults-1.2.csv`, signal);
  const tests = csv.split(/\r?\n/)
    .filter(l => l && !l.startsWith('#'))
    .map(l => { const [name, category, real, cwe] = l.split(','); return { name, category, real: real === 'true', cwe: Number(cwe) }; })
    .filter(t => counts[t.category]);
  for (const t of tests) counts[t.category].total++;

  let next = 0;
  let done = 0;
  let lastReport = 0;

  async function worker() {
    while (next < tests.length) {
      const t = tests[next++];
      try {
        const code = await fetchText(`${RAW}/${TESTCODE}/${t.name}.java`, signal);
        const flagged = runSecurityAnalysis(code, 'java').allIssues.some(i => i.cwe === t.cwe);
        const c = counts[t.category];
        if (t.real) flagged ? c.tp++ : c.fn++;
        else flagged ? c.fp++ : c.tn++;
        c.done++;
      } catch (err) {
        if (err.name === 'AbortError') throw err;
        errors++;
      }
      done++;
      const now = performance.now();
      if (now - lastReport > 100 || done === tests.length) {
        lastReport = now;
        report({ phase: 'analyze', done, total: tests.length, current: t.name });
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, worker));

  return {
    total: tests.length,
    errors,
    seconds: (performance.now() - started) / 1000,
    ...scoreCounts(counts),
  };
}
