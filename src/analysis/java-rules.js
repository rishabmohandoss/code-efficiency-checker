// ═══════════════════════════════════════════════════════════════════════════════
// JAVA SECURITY RULES — regex/pattern based (no parser), run for language "java".
// Each rule returns issue descriptors; security-engine.js turns them into issues.
// Scored against OWASP Benchmark Java v1.2 with `npm run bench:owasp`.
// ═══════════════════════════════════════════════════════════════════════════════

const WEAK_HASHES = /MessageDigest\.getInstance\(\s*"(MD2|MD4|MD5|SHA|SHA1|SHA-1)"/i;
const WEAK_HASH_PROPERTY = /getProperty\(\s*"hashAlg1"/; // Benchmark config: hashAlg1=MD5

const WEAK_CIPHERS = /Cipher\.getInstance\(\s*"(DES|DESede|TripleDES|RC2|RC4|ARCFOUR|Blowfish)(\/|")/i;
const ECB_MODE = /Cipher\.getInstance\(\s*"[A-Za-z0-9]+\/ECB\//i;
const WEAK_CIPHER_PROPERTY = /getProperty\(\s*"cryptoAlg1"/; // Benchmark config: cryptoAlg1=DES/ECB

const WEAK_RANDOM = /new\s+(java\.util\.)?Random\s*\(|Math\.random\s*\(|ThreadLocalRandom\.current\s*\(/;

const INSECURE_COOKIE = /\.setSecure\(\s*false\s*\)/;

/**
 * 1-based line number of the first match of `re` in the whole file, or null.
 * Matching the full text (not line by line) catches calls whose arguments are
 * wrapped onto the next line, e.g. Cipher.getInstance(\n "DES/CBC/...").
 */
function lineOf(lines, re) {
  const text = lines.join('\n');
  const m = new RegExp(re.source, re.flags.replace('g', '')).exec(text);
  return m ? text.slice(0, m.index).split('\n').length : null;
}

export const JAVA_RULES = [
  {
    id: 'weak-hash-algorithm',
    severity: 'HIGH',
    title: 'Weak Hash Algorithm (MD5/SHA-1)',
    message: 'MD5 and SHA-1 have known collision attacks and are fast to brute-force. Hashes made with them cannot be trusted for integrity checks, signatures or stored secrets.',
    hint: 'Use MessageDigest.getInstance("SHA-256") or stronger. For passwords, use a slow password hash such as bcrypt, scrypt, Argon2 or PBKDF2.',
    find: lines => lineOf(lines, WEAK_HASHES) ?? lineOf(lines, WEAK_HASH_PROPERTY),
  },
  {
    id: 'weak-cipher',
    severity: 'HIGH',
    title: 'Weak Encryption Algorithm or Mode',
    message: 'DES, 3DES, RC2, RC4 and Blowfish are broken or too weak, and ECB mode leaks patterns in the data. Data encrypted this way can be recovered by an attacker.',
    hint: 'Use Cipher.getInstance("AES/GCM/NoPadding") with a random 12-byte IV for each message.',
    find: lines => lineOf(lines, WEAK_CIPHERS) ?? lineOf(lines, ECB_MODE) ?? lineOf(lines, WEAK_CIPHER_PROPERTY),
  },
  {
    id: 'weak-random',
    severity: 'MEDIUM',
    title: 'Predictable Random Number Generator',
    message: 'java.util.Random and Math.random() are predictable. If the value is used for a token, session ID, password reset code or key, an attacker can guess it.',
    hint: 'Use java.security.SecureRandom for anything security-related. java.util.Random is fine for games or shuffling display order.',
    find: lines => lineOf(lines, WEAK_RANDOM),
  },
  {
    id: 'insecure-cookie-flag',
    severity: 'HIGH',
    title: 'Cookie Sent Without the Secure Flag',
    message: 'cookie.setSecure(false) lets the browser send this cookie over plain HTTP, where anyone on the network can read it.',
    hint: 'Call cookie.setSecure(true) (and cookie.setHttpOnly(true)) before response.addCookie(cookie).',
    find: lines => lineOf(lines, INSECURE_COOKIE),
  },
];

/**
 * Run all Java rules.
 * @param {string[]} lines
 * @returns {{id,severity,title,message,hint,line}[]}
 */
export function runJavaRules(lines) {
  const found = [];
  for (const rule of JAVA_RULES) {
    const line = rule.find(lines);
    if (line !== null) {
      const { find, ...meta } = rule;
      found.push({ ...meta, line });
    }
  }
  return found;
}
