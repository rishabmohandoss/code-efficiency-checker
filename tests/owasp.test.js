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

const servlet = (name, body) => `public class ${name} extends HttpServlet {
  public void doPost(HttpServletRequest request, HttpServletResponse response) throws IOException {
    String param = request.getParameter("p");
    ${body}
  }
}`;

describe('scoreBenchmark', () => {
  test('computes TP/FN/FP/TN and score per category', () => {
    const dir = makeBenchmarkFixture([
      // Real SQLi on one line
      { name: 'T1', category: 'sqli', real: true, cwe: 89,
        code: servlet('T1', 'stmt.execute("SELECT * FROM t WHERE a=\'" + param + "\'");') },
      // Real SQLi split over two statements
      { name: 'T2', category: 'sqli', real: true, cwe: 89,
        code: servlet('T2', 'String sql = "SELECT * FROM t WHERE a=\'" + param + "\'";\n    stmt.execute(sql);') },
      // Safe prepared statement (TN)
      { name: 'T3', category: 'sqli', real: false, cwe: 89,
        code: servlet('T3', 'PreparedStatement s = c.prepareStatement("SELECT * FROM t WHERE a=?");\n    s.setString(1, param);\n    s.execute();') },
      // Real SQLi but no request input in sight (library code) — not detected (FN)
      { name: 'T4', category: 'sqli', real: true, cwe: 89,
        code: 'class T4 { void f(String p) { stmt.execute("SELECT * FROM t WHERE a=\'" + p + "\'"); } }' },
    ]);
    const report = scoreBenchmark(dir);
    const sqli = report.categories.find(c => c.key === 'sqli');
    expect({ tp: sqli.tp, fn: sqli.fn, fp: sqli.fp, tn: sqli.tn }).toEqual({ tp: 2, fn: 1, fp: 0, tn: 1 });
    expect(sqli.tpr).toBeCloseTo(2 / 3);
    expect(sqli.score).toBeCloseTo(2 / 3);
    expect(report.total).toBe(4);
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

// ── Java detection ────────────────────────────────────────────────────────────
describe('Java pattern detection', () => {
  const ids = (code) => runSecurityAnalysis(code, 'java').allIssues.map(i => i.id);

  test('weak crypto, hashing, randomness and cookies', () => {
    expect(ids('MessageDigest md = MessageDigest.getInstance("MD5");')).toContain('weak-hash-algorithm');
    expect(ids('MessageDigest md = MessageDigest.getInstance("SHA-256");')).not.toContain('weak-hash-algorithm');
    expect(ids('Cipher c = Cipher.getInstance(\n  "DES/CBC/PKCS5Padding");')).toContain('weak-cipher');
    expect(ids('Cipher c = Cipher.getInstance("AES/ECB/PKCS5Padding");')).toContain('weak-cipher');
    expect(ids('Cipher c = Cipher.getInstance("AES/GCM/NoPadding");')).not.toContain('weak-cipher');
    expect(ids('long token = new java.util.Random().nextLong();')).toContain('weak-random');
    expect(ids('long token = new java.security.SecureRandom().nextLong();')).not.toContain('weak-random');
    expect(ids('cookie.setSecure(false);')).toContain('insecure-cookie-flag');
    expect(ids('cookie.setSecure(true);')).not.toContain('insecure-cookie-flag');
  });

  test('constant conditions decide whether user input reaches the sink', () => {
    const safe = servlet('S', 'int num = 106;\n    String bar = (7 * 18) + num > 200 ? "constant" : param;\n    stmt.execute("SELECT * FROM t WHERE a=\'" + bar + "\'");');
    const vuln = servlet('V', 'int num = 106;\n    String bar = (7 * 42) - num > 200 ? "constant" : param;\n    stmt.execute("SELECT * FROM t WHERE a=\'" + bar + "\'");');
    expect(ids(safe)).not.toContain('sql-injection');
    expect(ids(vuln)).toContain('sql-injection');
  });

  test('switch on a constant, maps and lists', () => {
    const sw = (target) => servlet('W', `char c = "ABC".charAt(${target});\n    String bar;\n    switch (c) {\n      case 'A': bar = param; break;\n      case 'B': bar = "safe"; break;\n      default: bar = "safe"; break;\n    }\n    response.getWriter().println(bar);`);
    expect(ids(sw(0))).toContain('xss-vulnerability');
    expect(ids(sw(1))).not.toContain('xss-vulnerability');

    const map = (key) => servlet('M', `java.util.HashMap<String,Object> m = new java.util.HashMap<String,Object>();\n    m.put("keyA", "safe");\n    m.put("keyB", param);\n    String bar = (String) m.get("${key}");\n    new java.io.File(bar);`);
    expect(ids(map('keyB'))).toContain('path-traversal');
    expect(ids(map('keyA'))).not.toContain('path-traversal');

    const list = servlet('L', 'java.util.List<String> l = new java.util.ArrayList<String>();\n    l.add("safe");\n    l.add(param);\n    l.add("moresafe");\n    l.remove(0);\n    String bar = l.get(1);\n    Runtime.getRuntime().exec("echo " + bar);');
    expect(ids(list)).not.toContain('command-injection');
  });

  test('encoders, numeric conversion and allowlists make input safe', () => {
    expect(ids(servlet('E', 'response.getWriter().println(org.owasp.esapi.ESAPI.encoder().encodeForHTML(param));'))).not.toContain('xss-vulnerability');
    expect(ids(servlet('N', 'int id = Integer.parseInt(param);\n    stmt.execute("SELECT * FROM t WHERE id=" + id);'))).not.toContain('sql-injection');
    expect(ids(servlet('A', 'if (!ALLOWED.contains(param)) return;\n    new java.io.File(BASE, param);'))).not.toContain('path-traversal');
  });

  test('helper methods, any request name and Spring parameters', () => {
    const helper = `public class H extends HttpServlet {
  protected void doGet(HttpServletRequest req, HttpServletResponse resp) { String id = req.getParameter("id"); load(id); }
  private void load(String id) { stmt.executeQuery("select * from t where id=" + id); }
}`;
    expect(ids(helper)).toContain('sql-injection');
    const spring = (q) => `@RestController class C { @GetMapping("/u") public List<User> u(@RequestParam("name") String name) { return jdbc.query(${q}, mapper${q.includes('?') ? ', name' : ''}); } }`;
    expect(ids(spring('"select * from users where name = \'" + name + "\'"'))).toContain('sql-injection');
    expect(ids(spring('"select * from users where name = ?"'))).not.toContain('sql-injection');
  });

  test('findings carry CWE and OWASP categories', () => {
    const issue = runSecurityAnalysis(servlet('X', 'response.getWriter().println(param);'), 'java').allIssues.find(i => i.id === 'xss-vulnerability');
    expect(issue).toMatchObject({ cwe: 79, owasp: 'A03', severity: 'CRITICAL' });
  });
});

// ── Live benchmark scoring ────────────────────────────────────────────────────
import { emptyCounts, scoreCounts } from '../src/utils/liveBenchmark.js';
describe('live benchmark scoring', () => {
  test('scores each category as TPR - FPR and averages', () => {
    const counts = emptyCounts();
    Object.assign(counts.sqli, { tp: 3, fn: 1, fp: 1, tn: 3 });
    const r = scoreCounts(counts);
    expect(r.categories.find(c => c.key === 'sqli').score).toBeCloseTo(0.5);
    expect(r.score).toBeCloseTo(0.5 / Object.keys(counts).length);
  });
});
