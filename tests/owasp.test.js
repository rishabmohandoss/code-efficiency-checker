// ═══════════════════════════════════════════════════════════════════════════════
// OWASP mapping, benchmark scoring and scan CLI tests
// Run: npm test
// ═══════════════════════════════════════════════════════════════════════════════

import { describe, test, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runSecurityAnalysis } from '../src/analysis/security-engine.js';
import { RULE_CLASSIFICATION, OWASP_TOP_10, BENCHMARK_CATEGORIES, buildOwaspReport, classifyRule } from '../src/analysis/owasp.js';
import { BENCHMARK_SAMPLES } from '../src/utils/owaspBenchmarkSamples.js';
import { scoreBenchmark } from '../scripts/owasp-benchmark.js';
import { parseArgs, scanLocal, toSarif } from '../scripts/scan.js';

// Rules in the security engine that are hygiene/performance checks, not vulnerabilities
const UNCLASSIFIED_BY_DESIGN = new Set([
  'api-calls-in-loop', 'blocking-operation', 'console-in-production', 'global-accumulation',
  'large-bundle-import', 'memory-leak-event-listener', 'memory-leak-interval', 'n-plus-one-query',
  'insecure-env-names', 'missing-env-example', 'unsafe-env-access', 'unused-dependency',
]);

describe('OWASP classification', () => {
  test('every security-engine rule is classified or explicitly unclassified', () => {
    const src = fs.readFileSync(new URL('../src/analysis/security-engine.js', import.meta.url), 'utf8');
    const ids = new Set([
      ...[...src.matchAll(/createIssue\(\s*'([a-z0-9-]+)'/g)].map(m => m[1]),
      ...[...src.matchAll(/\bid:\s*'([a-z0-9-]+)'/g)].map(m => m[1]),
    ]);
    expect(ids.size).toBeGreaterThan(50);
    const missing = [...ids].filter(id => !RULE_CLASSIFICATION[id] && !UNCLASSIFIED_BY_DESIGN.has(id));
    expect(missing).toEqual([]);
  });

  test('classifications use valid OWASP Top 10 ids and numeric CWEs', () => {
    const valid = new Set(OWASP_TOP_10.map(c => c.id));
    for (const [id, c] of Object.entries(RULE_CLASSIFICATION)) {
      expect(valid.has(c.owasp), id).toBe(true);
      expect(Number.isInteger(c.cwe), id).toBe(true);
    }
  });

  test('security findings carry cwe and owasp fields', () => {
    const result = runSecurityAnalysis('db.query("SELECT * FROM users WHERE id = " + userId);', 'javascript');
    const sqli = result.allIssues.find(i => i.id === 'sql-injection');
    expect(sqli).toBeDefined();
    expect(sqli.cwe).toBe(89);
    expect(sqli.owasp).toBe('A03');
  });

  test('unclassified rules get null cwe/owasp', () => {
    expect(classifyRule('n-plus-one-query')).toBeNull();
  });
});

describe('buildOwaspReport', () => {
  test('marks categories as fail / pass / uncovered', () => {
    const report = buildOwaspReport({ allIssues: [{ id: 'sql-injection', cwe: 89, owasp: 'A03' }] });
    const byId = Object.fromEntries(report.categories.map(c => [c.id, c]));
    expect(byId.A03.status).toBe('fail');
    expect(byId.A03.findings).toHaveLength(1);
    expect(byId.A10.status).toBe('pass');
    expect(report.categories).toHaveLength(10);
    expect(report.failed + report.passed + report.uncovered).toBe(10);
  });

  test('handles empty / missing results', () => {
    expect(buildOwaspReport(null).failed).toBe(0);
  });
});

// ── Benchmark scoring on a tiny Benchmark-shaped fixture ──────────────────────
// (hand-written; the real OWASP Benchmark files are not vendored)
function makeBenchmarkFixture(cases) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-'));
  const testDir = path.join(dir, 'src/main/java/org/owasp/benchmark/testcode');
  fs.mkdirSync(testDir, { recursive: true });
  const csv = ['# test name, category, real vulnerability, cwe, Benchmark version: 1.2, 2016-06-1'];
  for (const c of cases) {
    fs.writeFileSync(path.join(testDir, `${c.name}.java`), c.code);
    csv.push(`${c.name},${c.category},${c.real},${c.cwe}`);
  }
  fs.writeFileSync(path.join(dir, 'expectedresults-1.2.csv'), csv.join('\n') + '\n');
  return dir;
}

describe('scoreBenchmark', () => {
  test('computes TP/FN/FP/TN and score per category', () => {
    const dir = makeBenchmarkFixture([
      // Real SQLi the current single-line rule catches
      { name: 'T1', category: 'sqli', real: true, cwe: 89,
        code: 'class T1 { void f(String p) { stmt.execute("SELECT * FROM t WHERE a=\'" + p + "\'"); } }' },
      // Real SQLi split over two lines — currently missed (FN)
      { name: 'T2', category: 'sqli', real: true, cwe: 89,
        code: 'class T2 { void f(String p) {\n String sql = "SELECT * FROM t WHERE a=\'" + p + "\'";\n stmt.execute(sql); } }' },
      // Safe prepared statement (TN)
      { name: 'T3', category: 'sqli', real: false, cwe: 89,
        code: 'class T3 { void f(String p) { PreparedStatement s = c.prepareStatement("SELECT * FROM t WHERE a=?"); s.setString(1, p); } }' },
    ]);
    const report = scoreBenchmark(dir);
    const sqli = report.categories.find(c => c.key === 'sqli');
    expect({ tp: sqli.tp, fn: sqli.fn, fp: sqli.fp, tn: sqli.tn }).toEqual({ tp: 1, fn: 1, fp: 0, tn: 1 });
    expect(sqli.tpr).toBeCloseTo(0.5);
    expect(sqli.score).toBeCloseTo(0.5);
    expect(report.total).toBe(3);
  });
});

describe('Benchmark-style samples', () => {
  test('every Benchmark category has a vulnerable and a safe Java sample', () => {
    for (const key of Object.keys(BENCHMARK_CATEGORIES)) {
      const sample = BENCHMARK_SAMPLES[key];
      expect(sample, key).toBeDefined();
      expect(sample.vulnerable).toMatch(/extends HttpServlet/);
      expect(sample.safe).toMatch(/extends HttpServlet/);
      expect(sample.vulnerable).not.toBe(sample.safe);
    }
  });
});

// ── Scan CLI ──────────────────────────────────────────────────────────────────
describe('scan CLI', () => {
  test('parseArgs defaults and validation', () => {
    expect(parseArgs(['.'])).toMatchObject({ target: '.', mode: 'security', format: 'text' });
    expect(parseArgs(['x', '--mode', 'owasp', '--format', 'sarif', '--fail-on', 'high']))
      .toMatchObject({ mode: 'owasp', format: 'sarif', failOn: 'HIGH' });
    expect(() => parseArgs(['x', '--mode', 'nope'])).toThrow();
    expect(() => parseArgs(['x', '--fail-on', 'urgent'])).toThrow();
  });

  test('scanLocal walks a folder, skips node_modules and non-code files', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan-'));
    fs.writeFileSync(path.join(dir, 'app.js'), 'db.query("SELECT * FROM users WHERE id = " + id);\n');
    fs.writeFileSync(path.join(dir, 'README.md'), '# hi');
    fs.mkdirSync(path.join(dir, 'node_modules'));
    fs.writeFileSync(path.join(dir, 'node_modules', 'dep.js'), 'eval(x)');

    const scan = scanLocal(dir, 'security');
    expect(scan.results.map(r => r.path)).toEqual(['app.js']);
    expect(scan.results[0].analysis.allIssues.some(i => i.id === 'sql-injection')).toBe(true);
  });

  test('toSarif produces valid SARIF 2.1.0 with CWE tags', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sarif-'));
    fs.writeFileSync(path.join(dir, 'app.js'), 'db.query("SELECT * FROM users WHERE id = " + id);\n');
    const sarif = JSON.parse(toSarif(scanLocal(dir, 'security')));
    expect(sarif.version).toBe('2.1.0');
    const run = sarif.runs[0];
    const result = run.results.find(r => r.ruleId === 'sql-injection');
    expect(result.level).toBe('error');
    expect(result.locations[0].physicalLocation.artifactLocation.uri).toBe('app.js');
    expect(result.locations[0].physicalLocation.region.startLine).toBe(1);
    const rule = run.tool.driver.rules.find(r => r.id === 'sql-injection');
    expect(rule.properties.tags).toContain('external/cwe/cwe-89');
  });
});

describe('runBenchmarkSamples', () => {
  test('scores every sample pair with the category CWE', async () => {
    const { runBenchmarkSamples } = await import('../src/utils/owaspBenchmarkSamples.js');
    const run = runBenchmarkSamples(runSecurityAnalysis, BENCHMARK_CATEGORIES);
    expect(run.total).toBe(Object.keys(BENCHMARK_CATEGORIES).length);
    for (const r of Object.values(run.results)) {
      expect(typeof r.caught).toBe('boolean');
      expect(typeof r.falseAlarm).toBe('boolean');
    }
    expect(run.score).toBeCloseTo(run.tpr - run.fpr);
  });

  test('a fake analyzer that flags everything scores 0 (TPR 100%, FPR 100%)', async () => {
    const { runBenchmarkSamples } = await import('../src/utils/owaspBenchmarkSamples.js');
    const all = Object.values(BENCHMARK_CATEGORIES).map(c => ({ cwe: c.cwe }));
    const run = runBenchmarkSamples(() => ({ allIssues: all }), BENCHMARK_CATEGORIES);
    expect(run.tpr).toBe(1);
    expect(run.fpr).toBe(1);
    expect(run.score).toBe(0);
  });
});
