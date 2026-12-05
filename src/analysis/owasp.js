// ═══════════════════════════════════════════════════════════════════════════════
// OWASP MAPPING — CWE + OWASP Top 10 (2021) classification for security rules
// Pure data + helpers, no React dependencies (usable from the browser and Node)
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * OWASP Top 10 — 2021 edition.
 * https://owasp.org/Top10/
 */
export const OWASP_TOP_10 = [
  { id: 'A01', name: 'Broken Access Control' },
  { id: 'A02', name: 'Cryptographic Failures' },
  { id: 'A03', name: 'Injection' },
  { id: 'A04', name: 'Insecure Design' },
  { id: 'A05', name: 'Security Misconfiguration' },
  { id: 'A06', name: 'Vulnerable and Outdated Components' },
  { id: 'A07', name: 'Identification and Authentication Failures' },
  { id: 'A08', name: 'Software and Data Integrity Failures' },
  { id: 'A09', name: 'Security Logging and Monitoring Failures' },
  { id: 'A10', name: 'Server-Side Request Forgery' },
];

/**
 * Security rule id → { cwe, owasp }.
 * Rules not listed here (performance / hygiene checks such as
 * n-plus-one-query or missing-env-example) have no CWE / OWASP category.
 */
export const RULE_CLASSIFICATION = {
  // ── Secrets & credentials ──────────────────────────────────────────────────
  'hardcoded-api-key':          { cwe: 798,  owasp: 'A07' },
  'hardcoded-password':         { cwe: 798,  owasp: 'A07' },
  'hardcoded-db-connection':    { cwe: 798,  owasp: 'A07' },
  'hardcoded-jwt-secret':       { cwe: 798,  owasp: 'A07' },
  'hardcoded-oauth-secret':     { cwe: 798,  owasp: 'A07' },
  'hardcoded-private-key':      { cwe: 321,  owasp: 'A02' },
  'aws-key':                    { cwe: 798,  owasp: 'A07' },
  'aws-secret':                 { cwe: 798,  owasp: 'A07' },
  'azure-key':                  { cwe: 798,  owasp: 'A07' },
  'exposed-cloud-credentials':  { cwe: 798,  owasp: 'A07' },
  'secrets-in-client-code':     { cwe: 798,  owasp: 'A07' },
  'iac-hardcoded-secrets':      { cwe: 798,  owasp: 'A07' },
  'default-credentials':        { cwe: 1392, owasp: 'A07' },

  // ── Injection ─────────────────────────────────────────────────────────────
  'sql-injection':              { cwe: 89,   owasp: 'A03' },
  'nosql-injection':            { cwe: 943,  owasp: 'A03' },
  'command-injection':          { cwe: 78,   owasp: 'A03' },
  'xss-vulnerability':          { cwe: 79,   owasp: 'A03' },
  'missing-input-validation':   { cwe: 20,   owasp: 'A03' },
  'ldap-injection':             { cwe: 90,   owasp: 'A03' },
  'xpath-injection':            { cwe: 643,  owasp: 'A03' },

  // ── Access control ────────────────────────────────────────────────────────
  'path-traversal':             { cwe: 22,   owasp: 'A01' },
  'open-redirect':              { cwe: 601,  owasp: 'A01' },
  'idor-vulnerability':         { cwe: 639,  owasp: 'A01' },
  'missing-csrf-protection':    { cwe: 352,  owasp: 'A01' },
  'exposed-admin-panel':        { cwe: 284,  owasp: 'A01' },
  'privilege-escalation':       { cwe: 269,  owasp: 'A01' },
  'overly-permissive-iam':      { cwe: 732,  owasp: 'A01' },

  // ── Crypto / data protection ──────────────────────────────────────────────
  'plaintext-password':         { cwe: 256,  owasp: 'A02' },
  'weak-hashing':               { cwe: 328,  owasp: 'A02' },
  'missing-https':              { cwe: 319,  owasp: 'A02' },
  'unencrypted-cloud-storage':  { cwe: 311,  owasp: 'A02' },
  'weak-hash-algorithm':        { cwe: 328,  owasp: 'A02' },
  'weak-cipher':                { cwe: 327,  owasp: 'A02' },
  'weak-random':                { cwe: 330,  owasp: 'A02' },

  // ── Insecure design ───────────────────────────────────────────────────────
  'insecure-token-storage':     { cwe: 922,  owasp: 'A04' },
  'insecure-file-upload':       { cwe: 434,  owasp: 'A04' },
  'redos-vulnerability':        { cwe: 1333, owasp: 'A04' },
  'secrets-in-command-args':    { cwe: 214,  owasp: 'A04' },
  'trust-boundary-violation':   { cwe: 501,  owasp: 'A04' },

  // ── Misconfiguration ─────────────────────────────────────────────────────
  'insecure-cookie-settings':   { cwe: 614,  owasp: 'A05' },
  'insecure-cookie-flag':       { cwe: 614,  owasp: 'A05' },
  'cors-misconfiguration':      { cwe: 942,  owasp: 'A05' },
  'insecure-cors':              { cwe: 942,  owasp: 'A05' },
  'debug-mode-production':      { cwe: 489,  owasp: 'A05' },
  'missing-security-headers':   { cwe: 693,  owasp: 'A05' },
  'directory-listing':          { cwe: 548,  owasp: 'A05' },
  'env-in-git':                 { cwe: 538,  owasp: 'A05' },
  'env-not-in-gitignore':       { cwe: 538,  owasp: 'A05' },
  'container-running-as-root':  { cwe: 250,  owasp: 'A05' },
  'exposed-docker-daemon':      { cwe: 668,  owasp: 'A05' },
  'insecure-kubernetes-config': { cwe: 16,   owasp: 'A05' },
  'missing-network-policies':   { cwe: 16,   owasp: 'A05' },
  'overly-permissive-firewall': { cwe: 284,  owasp: 'A05' },
  'missing-resource-limits':    { cwe: 770,  owasp: 'A05' },

  // ── Components ────────────────────────────────────────────────────────────
  'potential-vulnerable-dependencies': { cwe: 1104, owasp: 'A06' },
  'very-old-dependency':        { cwe: 1104, owasp: 'A06' },
  'outdated-dependency':        { cwe: 1104, owasp: 'A06' },
  'vulnerabilities-detected':   { cwe: 1395, owasp: 'A06' },
  'missing-security-scans':     { cwe: 1104, owasp: 'A06' },

  // ── Authentication ────────────────────────────────────────────────────────
  'missing-authentication':     { cwe: 306,  owasp: 'A07' },
  'api-without-authentication': { cwe: 306,  owasp: 'A07' },
  'weak-password-policy':       { cwe: 521,  owasp: 'A07' },
  'missing-rate-limiting':      { cwe: 307,  owasp: 'A07' },
  'session-fixation':           { cwe: 384,  owasp: 'A07' },

  // ── Integrity / supply chain ──────────────────────────────────────────────
  'insecure-deserialization':   { cwe: 502,  owasp: 'A08' },
  'remote-script-execution':    { cwe: 494,  owasp: 'A08' },
  'unverified-dependencies-ci': { cwe: 494,  owasp: 'A08' },
  'secrets-exposed-to-forks':   { cwe: 732,  owasp: 'A08' },
  'overly-permissive-ci-token': { cwe: 732,  owasp: 'A08' },
  'multiple-powerful-tokens':   { cwe: 732,  owasp: 'A08' },
  'malicious-dependency':       { cwe: 506,  owasp: 'A08' },
  'typosquatting-risk':         { cwe: 506,  owasp: 'A08' },
  'missing-lock-file':          { cwe: 829,  owasp: 'A08' },

  // ── Logging ───────────────────────────────────────────────────────────────
  'secrets-in-ci-logs':         { cwe: 532,  owasp: 'A09' },

  // ── SSRF ──────────────────────────────────────────────────────────────────
  'ssrf-vulnerability':         { cwe: 918,  owasp: 'A10' },
};

/** @returns {{cwe:number, owasp:string}|null} */
export function classifyRule(ruleId) {
  return RULE_CLASSIFICATION[ruleId] || null;
}

/**
 * Build an OWASP Top 10 checklist from a security analysis result.
 * status: 'fail'     → at least one finding in this category
 *         'pass'     → rules exist for this category and none fired
 *         'uncovered'→ the engine has no rules for this category
 */
export function buildOwaspReport(securityResult) {
  const issues = securityResult?.allIssues || [];
  const ruleCount = {};
  for (const { owasp } of Object.values(RULE_CLASSIFICATION)) {
    ruleCount[owasp] = (ruleCount[owasp] || 0) + 1;
  }

  const categories = OWASP_TOP_10.map(cat => {
    const findings = issues.filter(i => i.owasp === cat.id);
    const rules = ruleCount[cat.id] || 0;
    const status = findings.length > 0 ? 'fail' : rules > 0 ? 'pass' : 'uncovered';
    return { ...cat, status, rules, findings };
  });

  return {
    categories,
    failed: categories.filter(c => c.status === 'fail').length,
    passed: categories.filter(c => c.status === 'pass').length,
    uncovered: categories.filter(c => c.status === 'uncovered').length,
    unclassified: issues.filter(i => !i.owasp),
  };
}

// ── OWASP Benchmark (Java v1.2) categories ───────────────────────────────────
// https://owasp.org/www-project-benchmark/
export const BENCHMARK_CATEGORIES = {
  cmdi:         { cwe: 78,  name: 'Command Injection' },
  crypto:       { cwe: 327, name: 'Weak Cryptography' },
  hash:         { cwe: 328, name: 'Weak Hashing' },
  ldapi:        { cwe: 90,  name: 'LDAP Injection' },
  pathtraver:   { cwe: 22,  name: 'Path Traversal' },
  securecookie: { cwe: 614, name: 'Insecure Cookie' },
  sqli:         { cwe: 89,  name: 'SQL Injection' },
  trustbound:   { cwe: 501, name: 'Trust Boundary Violation' },
  weakrand:     { cwe: 330, name: 'Weak Randomness' },
  xpathi:       { cwe: 643, name: 'XPath Injection' },
  xss:          { cwe: 79,  name: 'Cross-Site Scripting' },
};
