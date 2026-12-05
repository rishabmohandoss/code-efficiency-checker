// ═══════════════════════════════════════════════════════════════════════════════
// OWASP BENCHMARK-STYLE SAMPLES — one vulnerable + one safe test case per
// Benchmark category, written in the Benchmark's servlet style.
// Hand-written for this project (the real Benchmark files are GPL-2.0 and are
// not bundled). Used by the "Try OWASP Benchmark" dropdown.
// ═══════════════════════════════════════════════════════════════════════════════

const servlet = (name, category, body) => `package org.owasp.benchmark.testcode;

import java.io.IOException;
import javax.servlet.ServletException;
import javax.servlet.annotation.WebServlet;
import javax.servlet.http.HttpServlet;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;

@WebServlet(value = "/${category}-00/${name}")
public class ${name} extends HttpServlet {

    @Override
    public void doPost(HttpServletRequest request, HttpServletResponse response)
            throws ServletException, IOException {
        response.setContentType("text/html;charset=UTF-8");
        String param = request.getParameter("${name}");
        if (param == null) param = "";

${body.trim().split('\n').map(l => '        ' + l).join('\n')}
    }
}
`;

const SAMPLE_BODIES = {
  sqli: {
    vulnerable: `
String sql = "SELECT * FROM USERS WHERE USERNAME='foo' AND PASSWORD='" + param + "'";
try {
    java.sql.Statement statement = org.owasp.benchmark.helpers.DatabaseHelper.getSqlStatement();
    statement.execute(sql);
} catch (java.sql.SQLException e) {
    throw new ServletException(e);
}`,
    safe: `
String sql = "SELECT * FROM USERS WHERE USERNAME='foo' AND PASSWORD=?";
try {
    java.sql.PreparedStatement statement =
        org.owasp.benchmark.helpers.DatabaseHelper.getSqlConnection().prepareStatement(sql);
    statement.setString(1, param);
    statement.execute();
} catch (java.sql.SQLException e) {
    throw new ServletException(e);
}`,
  },
  xss: {
    vulnerable: `
response.setHeader("X-XSS-Protection", "0");
response.getWriter().print("Hello " + param);`,
    safe: `
response.setHeader("X-XSS-Protection", "0");
response.getWriter().print("Hello " + org.owasp.esapi.ESAPI.encoder().encodeForHTML(param));`,
  },
  cmdi: {
    vulnerable: `
String cmd = org.owasp.benchmark.helpers.Utils.getInsecureOSCommandString(this.getClass().getClassLoader());
Runtime r = Runtime.getRuntime();
Process p = r.exec(cmd + param);
org.owasp.benchmark.helpers.Utils.printOSCommandResults(p, response);`,
    safe: `
String bar = "safe!";
String cmd = org.owasp.benchmark.helpers.Utils.getInsecureOSCommandString(this.getClass().getClassLoader());
Runtime r = Runtime.getRuntime();
Process p = r.exec(cmd + bar);
org.owasp.benchmark.helpers.Utils.printOSCommandResults(p, response);`,
  },
  pathtraver: {
    vulnerable: `
java.io.File fileTarget = new java.io.File(org.owasp.benchmark.helpers.Utils.TESTFILES_DIR, param);
java.io.FileInputStream fis = new java.io.FileInputStream(fileTarget);
response.getWriter().println("Read " + fis.available() + " bytes");`,
    safe: `
String fileName = "FileName";
java.io.File fileTarget = new java.io.File(org.owasp.benchmark.helpers.Utils.TESTFILES_DIR, fileName);
java.io.FileInputStream fis = new java.io.FileInputStream(fileTarget);
response.getWriter().println("Read " + fis.available() + " bytes");`,
  },
  hash: {
    vulnerable: `
try {
    java.security.MessageDigest md = java.security.MessageDigest.getInstance("MD5");
    md.update(param.getBytes());
    byte[] result = md.digest();
    response.getWriter().println("Hash stored: " + result.length + " bytes");
} catch (java.security.NoSuchAlgorithmException e) {
    throw new ServletException(e);
}`,
    safe: `
try {
    java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256");
    md.update(param.getBytes());
    byte[] result = md.digest();
    response.getWriter().println("Hash stored: " + result.length + " bytes");
} catch (java.security.NoSuchAlgorithmException e) {
    throw new ServletException(e);
}`,
  },
  crypto: {
    vulnerable: `
try {
    javax.crypto.Cipher c = javax.crypto.Cipher.getInstance("DES/CBC/PKCS5Padding");
    javax.crypto.SecretKey key = javax.crypto.KeyGenerator.getInstance("DES").generateKey();
    c.init(javax.crypto.Cipher.ENCRYPT_MODE, key);
    byte[] result = c.doFinal(param.getBytes());
    response.getWriter().println("Encrypted " + result.length + " bytes");
} catch (java.security.GeneralSecurityException e) {
    throw new ServletException(e);
}`,
    safe: `
try {
    javax.crypto.Cipher c = javax.crypto.Cipher.getInstance("AES/GCM/NoPadding");
    javax.crypto.SecretKey key = javax.crypto.KeyGenerator.getInstance("AES").generateKey();
    c.init(javax.crypto.Cipher.ENCRYPT_MODE, key);
    byte[] result = c.doFinal(param.getBytes());
    response.getWriter().println("Encrypted " + result.length + " bytes");
} catch (java.security.GeneralSecurityException e) {
    throw new ServletException(e);
}`,
  },
  weakrand: {
    vulnerable: `
long l = new java.util.Random().nextLong();
String rememberMeKey = Long.toString(l);
request.getSession().setAttribute("rememberMeKey", rememberMeKey);
response.getWriter().println("Remember-me token issued");`,
    safe: `
java.security.SecureRandom secureRandom = java.security.SecureRandom.getInstance("SHA1PRNG");
String rememberMeKey = Long.toString(secureRandom.nextLong());
request.getSession().setAttribute("rememberMeKey", rememberMeKey);
response.getWriter().println("Remember-me token issued");`,
  },
  securecookie: {
    vulnerable: `
javax.servlet.http.Cookie cookie = new javax.servlet.http.Cookie("SomeCookie", param);
cookie.setSecure(false);
cookie.setHttpOnly(true);
cookie.setPath(request.getRequestURI());
response.addCookie(cookie);`,
    safe: `
javax.servlet.http.Cookie cookie = new javax.servlet.http.Cookie("SomeCookie", param);
cookie.setSecure(true);
cookie.setHttpOnly(true);
cookie.setPath(request.getRequestURI());
response.addCookie(cookie);`,
  },
  ldapi: {
    vulnerable: `
org.owasp.benchmark.helpers.LDAPManager ads = new org.owasp.benchmark.helpers.LDAPManager();
javax.naming.directory.DirContext ctx = ads.getDirContext();
String filter = "(&(objectclass=person)(uid=" + param + "))";
javax.naming.directory.SearchControls sc = new javax.naming.directory.SearchControls();
ctx.search("ou=users,ou=system", filter, sc);`,
    safe: `
org.owasp.benchmark.helpers.LDAPManager ads = new org.owasp.benchmark.helpers.LDAPManager();
javax.naming.directory.DirContext ctx = ads.getDirContext();
String filter = "(&(objectclass=person)(uid=foo))";
javax.naming.directory.SearchControls sc = new javax.naming.directory.SearchControls();
ctx.search("ou=users,ou=system", filter, sc);`,
  },
  xpathi: {
    vulnerable: `
javax.xml.xpath.XPath xp = javax.xml.xpath.XPathFactory.newInstance().newXPath();
String expression = "/Employees/Employee[@emplid='" + param + "']";
String result = xp.evaluate(expression, org.owasp.benchmark.helpers.Utils.getEmployeesDocument());
response.getWriter().println("Your query results are: " + result);`,
    safe: `
javax.xml.xpath.XPath xp = javax.xml.xpath.XPathFactory.newInstance().newXPath();
String expression = "/Employees/Employee[@emplid='101']";
String result = xp.evaluate(expression, org.owasp.benchmark.helpers.Utils.getEmployeesDocument());
response.getWriter().println("Your query results are: " + result);`,
  },
  trustbound: {
    vulnerable: `
request.getSession().setAttribute("userid", param);
response.getWriter().println("Item: 'userid' saved in session.");`,
    safe: `
request.getSession().setAttribute("userid", "guest");
response.getWriter().println("Item: 'userid' saved in session.");`,
  },
};

/**
 * Run the security engine on every sample, scoring the same way as the
 * official harness: a sample counts as "flagged" when any finding carries the
 * category's CWE.
 * @param {(code: string, language: string) => object} analyze - e.g. runSecurityAnalysis
 * @param {Record<string, {cwe: number}>} categories - e.g. BENCHMARK_CATEGORIES
 */
export function runBenchmarkSamples(analyze, categories) {
  const flagged = (code, cwe) => analyze(code, 'java').allIssues.some(i => i.cwe === cwe);
  const results = {};
  for (const [key, sample] of Object.entries(BENCHMARK_SAMPLES)) {
    const cwe = categories[key]?.cwe;
    results[key] = {
      caught: flagged(sample.vulnerable, cwe),   // true positive
      falseAlarm: flagged(sample.safe, cwe),     // false positive
    };
  }
  const values = Object.values(results);
  const tpr = values.filter(r => r.caught).length / values.length;
  const fpr = values.filter(r => r.falseAlarm).length / values.length;
  return { results, total: values.length, tpr, fpr, score: tpr - fpr };
}

/** category key → { vulnerable: javaSource, safe: javaSource } */
export const BENCHMARK_SAMPLES = Object.fromEntries(
  Object.entries(SAMPLE_BODIES).map(([category, bodies], i) => {
    const n = String(i * 2 + 1).padStart(5, '0');
    const m = String(i * 2 + 2).padStart(5, '0');
    return [category, {
      vulnerable: servlet(`BenchmarkSample${n}`, category, bodies.vulnerable),
      safe: servlet(`BenchmarkSample${m}`, category, bodies.safe),
    }];
  })
);
