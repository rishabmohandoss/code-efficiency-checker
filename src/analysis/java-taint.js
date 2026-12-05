// ═══════════════════════════════════════════════════════════════════════════════
// JAVA TAINT SCANNER — pattern-based (regex + brace tracking, no parser library).
//
// Follows user input (request.getParameter, headers, cookies, ...) through
// assignments, string building, collections and helper methods to dangerous
// calls (SQL, OS commands, file paths, LDAP, XPath, HTML output, session).
//
// It understands the common ways safe code discards user input:
//   - branches whose condition is a constant (if / ternary / switch)
//   - values overwritten with literals
//   - map keys and list positions that never held user input
//   - encoders/escapers for the matching output context
//
// Conditions are evaluated with a tiny arithmetic evaluator; analyzed code is
// never executed (no eval / Function).
// ═══════════════════════════════════════════════════════════════════════════════

// ── Sources ────────────────────────────────────────────────────────────────────
const SOURCE_RE = /\b[A-Za-z_$][\w$]*\s*\.\s*(getParameter\w*|getHeader\w*|getCookies|getQueryString|getReader|getInputStream|getRequestURI|getRequestURL|getPathInfo|getRemoteUser)\s*\(|\.getValue\s*\(\s*\)|\.getTheParameter\s*\(/;

// ── Sinks per category ─────────────────────────────────────────────────────────
// `args` returns the text whose taint decides the finding (the call arguments).
export const SINKS = {
  sqli: [
    /\.\s*(execute|executeQuery|executeUpdate|executeLargeUpdate|addBatch|prepareStatement|prepareCall|nativeSQL)\s*\(/,
    /\.\s*(query|queryForObject|queryForList|queryForMap|queryForRowSet|queryForLong|queryForInt|update|batchUpdate)\s*\(/,
  ],
  cmdi: [
    /\.\s*exec\s*\(/,
    /new\s+(java\.lang\.)?ProcessBuilder\s*\(/,
    /\.\s*command\s*\(/,
  ],
  pathtraver: [
    /new\s+(java\.io\.)?(File|FileInputStream|FileOutputStream|FileReader|FileWriter|RandomAccessFile)\s*\(/,
    /(java\.nio\.file\.)?Paths\s*\.\s*get\s*\(/,
    /java\.nio\.file\.Files\s*\.\s*(newInputStream|newOutputStream|readAllBytes|readAllLines|write)\s*\(/,
  ],
  ldapi: [/\.\s*search\s*\(/],
  xpathi: [/\.\s*(evaluate|compile)\s*\(/],
  xss: [
    /getWriter\s*\(\s*\)\s*\.\s*(print|println|write|format|printf|append)\s*\(/,
    /\bout\s*\.\s*(print|println|write|format|printf)\s*\(/,
  ],
  trustbound: [/\.\s*(setAttribute|putValue)\s*\(/],
};

// ── Sanitizers: make a value safe for the listed categories ────────────────────
const SANITIZERS = [
  { re: /encodeForHTML(Attribute)?\s*\(|escapeHtml\d?\s*\(|htmlEscape\s*\(|Encode\s*\.\s*forHtml\w*\s*\(/, safeFor: ['xss'] },
  { re: /encodeForJavaScript\s*\(|escapeEcmaScript\s*\(/, safeFor: ['xss'] },
  { re: /encodeForSQL\s*\(/, safeFor: ['sqli'] },
  { re: /encodeForLDAP\s*\(|encodeForDN\s*\(/, safeFor: ['ldapi'] },
  { re: /encodeForXPath\s*\(/, safeFor: ['xpathi'] },
  { re: /encodeForOS\s*\(/, safeFor: ['cmdi'] },
  // converting to a number / boolean / UUID leaves no room for injected text
  { re: /\b(Integer\.parseInt|Integer\.valueOf|Long\.parseLong|Long\.valueOf|Short\.parseShort|Double\.parseDouble|Float\.parseFloat|Boolean\.parseBoolean|UUID\.fromString)\s*\(/,
    safeFor: ['sqli', 'cmdi', 'pathtraver', 'ldapi', 'xpathi', 'xss', 'trustbound'] },
];

const CATEGORIES = Object.keys(SINKS);

// ── Taint values ───────────────────────────────────────────────────────────────
// null = clean; otherwise { safe: Set<category> } (tainted, except where safe).
const TAINT = () => ({ safe: new Set() });
function merge(a, b) {
  if (!a) return b;
  if (!b) return a;
  return { safe: new Set([...a.safe].filter(c => b.safe.has(c))) };
}
const isTaintedFor = (t, cat) => !!t && !t.safe.has(cat);

// ── Tiny constant evaluator (numbers, chars, strings; + - * / %; comparisons) ──
function tokenize(expr) {
  const tokens = [];
  const re = /\s*(\d+(?:\.\d+)?|'(?:\\.|[^'])'|"(?:\\.|[^"])*"|==|!=|>=|<=|&&|\|\||[-+*/%()<>!])/y;
  let m;
  let pos = 0;
  while (pos < expr.length) {
    re.lastIndex = pos;
    m = re.exec(expr);
    if (!m) return null;
    tokens.push(m[1]);
    pos = re.lastIndex;
    while (pos < expr.length && /\s/.test(expr[pos])) pos++;
  }
  return tokens;
}

function parseValue(tok) {
  if (/^\d/.test(tok)) return Number(tok);
  if (tok[0] === "'") return tok.length === 3 ? tok[1] : JSON.parse(`"${tok.slice(1, -1)}"`);
  if (tok[0] === '"') return JSON.parse(tok);
  return undefined;
}

/** Evaluate a constant expression; returns undefined when not constant. */
export function evalConst(expr) {
  const tokens = tokenize(expr.trim());
  if (!tokens || tokens.length === 0) return undefined;
  let i = 0;
  const peek = () => tokens[i];
  const next = () => tokens[i++];
  const PREC = { '||': 1, '&&': 2, '==': 3, '!=': 3, '<': 4, '>': 4, '<=': 4, '>=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6 };

  function primary() {
    const t = next();
    if (t === undefined) throw 0;
    if (t === '(') { const v = binary(0); if (next() !== ')') throw 0; return v; }
    if (t === '-') return -primary();
    if (t === '!') return !primary();
    const v = parseValue(t);
    if (v === undefined) throw 0;
    return v;
  }
  function binary(minPrec) {
    let left = primary();
    while (PREC[peek()] !== undefined && PREC[peek()] > minPrec) {
      const op = next();
      const right = binary(PREC[op]);
      switch (op) {
        case '+': left = left + right; break;
        case '-': left = left - right; break;
        case '*': left = left * right; break;
        case '/': left = typeof left === 'number' && right !== 0 ? Math.trunc(left / right) : NaN; break;
        case '%': left = left % right; break;
        case '<': left = left < right; break;
        case '>': left = left > right; break;
        case '<=': left = left <= right; break;
        case '>=': left = left >= right; break;
        case '==': left = left === right; break;
        case '!=': left = left !== right; break;
        case '&&': left = left && right; break;
        case '||': left = left || right; break;
      }
    }
    return left;
  }
  try {
    const v = binary(0);
    return i === tokens.length && !Number.isNaN(v) ? v : undefined;
  } catch {
    return undefined;
  }
}

// ── Source preparation ────────────────────────────────────────────────────────
/** Remove comments but keep string/char literals and line structure. */
function stripComments(code) {
  let out = '';
  let i = 0;
  while (i < code.length) {
    const c = code[i];
    const n = code[i + 1];
    if (c === '/' && n === '/') {
      while (i < code.length && code[i] !== '\n') i++;
    } else if (c === '/' && n === '*') {
      i += 2;
      while (i < code.length && !(code[i] === '*' && code[i + 1] === '/')) { if (code[i] === '\n') out += '\n'; i++; }
      i += 2;
    } else if (c === '"' || c === "'") {
      const q = c;
      out += c; i++;
      while (i < code.length && code[i] !== q) {
        if (code[i] === '\\') { out += code[i++]; }
        out += code[i++];
      }
      out += code[i++] || '';
    } else {
      out += c; i++;
    }
  }
  return out;
}

/**
 * Split into a flat list of tokens: statements, block openers and closers.
 * Array initialisers ("= {", "[] {") stay inside their statement.
 * Each item: { kind: 'stmt'|'open'|'close', text, line }
 */
function scanStatements(code) {
  const items = [];
  let buf = '';
  let line = 1;
  let startLine = 1;
  let paren = 0;
  let initDepth = 0;
  const push = (kind, text) => {
    const t = text.trim();
    if (kind !== 'stmt' || t) items.push({ kind, text: t, line: startLine });
  };
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c === '"' || c === "'") {
      const q = c;
      buf += c;
      for (i++; i < code.length && code[i] !== q; i++) {
        if (code[i] === '\\') buf += code[i++];
        buf += code[i];
      }
      buf += q;
      continue;
    }
    if (c === '\n') line++;
    if (!buf.trim()) startLine = line;
    if (c === '(') paren++;
    if (c === ')') paren--;
    if (c === '{') {
      if (initDepth > 0 || /(=|\]|\breturn)\s*$/.test(buf) || paren > 0) { initDepth++; buf += c; continue; }
      push('open', buf); buf = ''; startLine = line; continue;
    }
    if (c === '}') {
      if (initDepth > 0) { initDepth--; buf += c; continue; }
      push('stmt', buf); buf = '';
      items.push({ kind: 'close', text: '}', line });
      startLine = line;
      continue;
    }
    if (c === ';' && paren === 0 && initDepth === 0) { push('stmt', buf); buf = ''; startLine = line; continue; }
    // case labels end at ':' — emit them as their own statement
    if (c === ':' && paren === 0 && initDepth === 0 && /^\s*(case\s+[^:?]+|default)\s*$/.test(buf)) {
      push('stmt', buf + ':'); buf = ''; startLine = line; continue;
    }
    buf += c;
  }
  push('stmt', buf);
  return items;
}

// ── Expression helpers ────────────────────────────────────────────────────────
const IDENT = /[A-Za-z_$][\w$]*/g;

/** Split top-level comma-separated arguments of a call starting at `open` (index of '('). */
function callArgs(text, open) {
  const args = [];
  let depth = 0;
  let cur = '';
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'") {
      const q = c; cur += c;
      for (i++; i < text.length && text[i] !== q; i++) { if (text[i] === '\\') cur += text[i++]; cur += text[i]; }
      cur += q; continue;
    }
    if (c === '(' || c === '[' || c === '{') { depth++; if (depth === 1 && c === '(') continue; }
    if (c === ')' || c === ']' || c === '}') { depth--; if (depth === 0) { args.push(cur.trim()); return args; } }
    if (c === ',' && depth === 1) { args.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  return args;
}

/** Find `? :` at top level of an expression; returns [cond, a, b] or null. */
function splitTernary(expr) {
  let depth = 0;
  let q = -1;
  for (let i = 0; i < expr.length; i++) {
    const c = expr[i];
    if (c === '"' || c === "'") { const qc = c; for (i++; i < expr.length && expr[i] !== qc; i++) if (expr[i] === '\\') i++; continue; }
    if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (c === '?' && depth === 0 && q === -1) q = i;
    else if (c === ':' && depth === 0 && q !== -1) return [expr.slice(0, q), expr.slice(q + 1, i), expr.slice(i + 1)];
  }
  return null;
}

// ── Analyzer ─────────────────────────────────────────────────────────────────
class Scope {
  constructor() {
    this.taint = new Map();     // var -> taint
    this.consts = new Map();    // var -> constant value (number | string | char)
    this.maps = new Map();      // var -> Map(key -> taint), key '*' = unknown key
    this.lists = new Map();     // var -> array of taint
  }
}

function substituteConsts(expr, scope) {
  return expr
    .replace(/"((?:\\.|[^"\\])*)"\s*\.\s*charAt\s*\(\s*(\d+)\s*\)/g, (_, s, n) => `'${JSON.parse(`"${s}"`)[Number(n)] ?? ''}'`)
    .replace(/\b([A-Za-z_$][\w$]*)\s*\.\s*charAt\s*\(\s*(\d+)\s*\)/g, (m, v, n) => {
      const s = scope.consts.get(v);
      return typeof s === 'string' ? `'${s[Number(n)] ?? ''}'` : m;
    })
    .replace(/\b([A-Za-z_$][\w$]*)\b(?!\s*\()/g, (m, v) => {
      if (!scope.consts.has(v)) return m;
      const val = scope.consts.get(v);
      return typeof val === 'number' ? String(val) : JSON.stringify(val).replace(/^"(.)"$/, "'$1'");
    });
}

function constOf(expr, scope) {
  return evalConst(substituteConsts(expr, scope));
}

/**
 * Taint of an expression.
 * @param {string} expr
 * @param {Scope} scope
 * @param {Map<string, object>} summaries - helper method name -> { returns: (argTaints) => taint }
 */
function exprTaint(expr, scope, summaries) {
  expr = expr.trim();
  if (!expr) return null;

  // Ternary with a constant condition picks one branch
  const tern = splitTernary(expr);
  if (tern) {
    const cond = constOf(tern[0], scope);
    if (cond === true) return exprTaint(tern[1], scope, summaries);
    if (cond === false) return exprTaint(tern[2], scope, summaries);
    return merge(merge(exprTaint(tern[1], scope, summaries), exprTaint(tern[2], scope, summaries)), null);
  }

  // Sanitizer call wrapping the value
  for (const s of SANITIZERS) {
    const m = s.re.exec(expr);
    if (m) {
      const open = expr.indexOf('(', m.index + m[0].length - 1);
      const inner = callArgs(expr, open).join(',');
      const t = exprTaint(inner, scope, summaries);
      const rest = expr.slice(0, m.index) + ' ' + expr.slice(open + inner.length + 2);
      const restT = exprTaint(rest.replace(/^[\s.(]+|[\s.)]+$/g, ''), scope, summaries);
      const cleaned = t ? { safe: new Set([...t.safe, ...s.safeFor]) } : null;
      return merge(cleaned, restT);
    }
  }

  if (SOURCE_RE.test(expr)) return TAINT();

  // map.get(key) / list.get(i) / list.remove(i)
  let t = null;
  let rest = expr;
  rest = rest.replace(/\b([A-Za-z_$][\w$]*)\s*\.\s*get\s*\(\s*("(?:\\.|[^"])*"|[^()]*)\s*\)/g, (m, v, arg) => {
    if (scope.maps.has(v)) {
      const map = scope.maps.get(v);
      const key = constOf(arg, scope);
      const kt = key !== undefined && map.has(String(key)) ? map.get(String(key)) : (key === undefined ? [...map.values()].reduce(merge, null) : map.get('*') || null);
      t = merge(t, kt);
      return ' ';
    }
    if (scope.lists.has(v)) {
      const list = scope.lists.get(v);
      const idx = constOf(arg, scope);
      t = merge(t, typeof idx === 'number' ? list[idx] || null : list.reduce(merge, null));
      return ' ';
    }
    return m;
  });

  // helper method calls with summaries
  rest = rest.replace(/(?:\bnew\s+[\w.]+\s*\(\s*\)\s*\.\s*)?\b([A-Za-z_$][\w$]*)\s*\(/g, (m, name, offset) => {
    if (!summaries.has(name)) return m;
    const open = rest.indexOf('(', offset + m.length - 1);
    const args = callArgs(rest, open).map(a => exprTaint(a, scope, summaries));
    t = merge(t, summaries.get(name)(args));
    return `__summarized__(`;
  });
  // drop summarized call arguments so they don't taint the expression directly
  while (rest.includes('__summarized__(')) {
    const i = rest.indexOf('__summarized__(');
    const args = callArgs(rest, i + '__summarized__'.length);
    rest = rest.slice(0, i) + ' ' + rest.slice(i + '__summarized__'.length + args.join(',').length + 2);
  }

  // strip string literals, then look for tainted identifiers
  const noStrings = rest.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])'/g, ' ');
  for (const id of noStrings.match(IDENT) || []) {
    if (scope.taint.has(id)) t = merge(t, scope.taint.get(id));
    if (scope.lists.has(id) && !/\.\s*(size|isEmpty)\s*\(/.test(noStrings)) t = merge(t, scope.lists.get(id).reduce(merge, null));
  }
  return t;
}

/**
 * If a statement starts with a control-flow header without braces, split it:
 * "if (x) a = b" -> { head: "if (x)", rest: "a = b" }.
 */
function leadingHeader(text) {
  let m = /^(else\s+if|if|while|for)\s*\(/.exec(text);
  if (m) {
    const open = m[0].length - 1;
    let depth = 0;
    for (let i = open; i < text.length; i++) {
      const c = text[i];
      if (c === '"' || c === "'") { const q = c; for (i++; i < text.length && text[i] !== q; i++) if (text[i] === '\\') i++; continue; }
      if (c === '(') depth++;
      if (c === ')' && --depth === 0) {
        const rest = text.slice(i + 1).trim();
        return rest ? { head: text.slice(0, i + 1), rest } : null;
      }
    }
    return null;
  }
  m = /^else\s+(?!if\b)([\s\S]+)$/.exec(text);
  return m ? { head: 'else', rest: m[1].trim() } : null;
}

const ALL_CATEGORIES = ['sqli', 'cmdi', 'pathtraver', 'ldapi', 'xpathi', 'xss', 'trustbound'];
const GUARD_CHECK = /\.\s*(contains|containsKey|matches|equals|equalsIgnoreCase)\s*\(\s*([A-Za-z_$][\w$]*)\s*\)|\b(isValid\w*|validate\w*|isAllowed\w*)\s*\(\s*([A-Za-z_$][\w$]*)\s*\)/;

/** Variable checked by a negated allowlist test: "!ALLOWED.contains(f)" -> "f" */
function guardedVar(cond) {
  if (!/^\s*!/.test(cond)) return null;
  const m = GUARD_CHECK.exec(cond);
  return m ? (m[2] || m[4]) : null;
}

const DECL_TYPES = /^(?:final\s+)?(?:[\w.$]+(?:\s*<[^=]*>)?(?:\s*\[\s*\])*)\s+(?=[A-Za-z_$][\w$]*\s*(=|$))/;

/**
 * Analyse one method body (list of scanned items).
 * @returns {{ findings: {category, line}[], returnTaint }}
 */
function analyzeBody(items, scope, summaries) {
  const findings = [];
  let returnTaint = null;

  // Control-flow context stack
  const stack = [];          // { kind, live, conditional, switchValue, matched, done, ifValue }
  let lastIf = null;         // value of the most recently closed if-condition at this level

  const isLive = () => stack.every(f => f.live);
  const inConditional = () => stack.some(f => f.conditional);

  function assign(name, taint, valueExpr) {
    const c = valueExpr !== undefined ? constOf(valueExpr, scope) : undefined;
    if (inConditional()) {
      // a branch may or may not run: keep existing taint (union), forget constants
      if (taint) scope.taint.set(name, merge(scope.taint.get(name) || null, taint) || taint);
      scope.consts.delete(name);
      return;
    }
    if (taint) scope.taint.set(name, taint);
    else scope.taint.delete(name);
    if (c !== undefined && typeof c !== 'boolean') scope.consts.set(name, c);
    else scope.consts.delete(name);
  }

  function checkSinks(text, line) {
    for (const cat of CATEGORIES) {
      for (const re of SINKS[cat]) {
        const m = re.exec(text);
        if (!m) continue;
        const open = text.indexOf('(', m.index + m[0].length - 1);
        const args = callArgs(text, open);
        let argText = args.join(',');
        // sink-specific argument selection
        if (cat === 'xss' && /format|printf/.test(m[0]) && args.length > 1 && /Locale/.test(args[0])) argText = args.slice(1).join(',');
        // SQL: only the query text matters; later arguments are bound parameters
        // (batchUpdate(String...) is the exception: every argument is SQL text)
        if (cat === 'sqli' && !/batchUpdate/.test(m[0])) argText = args[0] || '';
        const t = exprTaint(argText, scope, summaries);
        // receiver taint, e.g. ProcessBuilder pb = new ProcessBuilder(); pb.command(list)
        if (isTaintedFor(t, cat)) findings.push({ category: cat, line });
      }
    }
  }

  function openFrame(h) {
    let frame;
    let mm;
    if ((mm = /^(?:\}\s*)?else\s+if\s*\((.*)\)\s*$/s.exec(h))) {
      const v = constOf(mm[1], scope);
      const prevTrue = lastIf === true;
      frame = { kind: 'if', live: !prevTrue && v !== false, conditional: v === undefined || lastIf === undefined, ifValue: prevTrue ? true : v };
    } else if ((mm = /^if\s*\((.*)\)\s*$/s.exec(h))) {
      const v = constOf(mm[1], scope);
      frame = { kind: 'if', live: v !== false, conditional: v === undefined, ifValue: v, guard: guardedVar(mm[1]), onlyExits: true };
    } else if (/^(?:\}\s*)?else\s*$/.test(h)) {
      frame = { kind: 'else', live: lastIf !== true, conditional: lastIf === undefined };
    } else if ((mm = /^switch\s*\((.*)\)\s*$/s.exec(h))) {
      const v = constOf(mm[1], scope);
      frame = { kind: 'switch', live: true, conditional: v === undefined, switchValue: v, matched: v === undefined, done: false };
    } else if (/^(for|while|do)\b/.test(h)) {
      frame = { kind: 'loop', live: true, conditional: true };
    } else {
      frame = { kind: 'block', live: true, conditional: false }; // try / catch / finally / bare blocks
      if (/^(catch|finally)\b/.test(h)) frame.conditional = true;
    }
    stack.push(frame);
    lastIf = null;
  }

  function closeFrame() {
    const f = stack.pop();
    if (f && f.guard && f.onlyExits && f.sawExit && scope.taint.has(f.guard)) {
      scope.taint.set(f.guard, { safe: new Set(ALL_CATEGORIES) });
    }
    lastIf = f && (f.kind === 'if') ? f.ifValue : (f && f.kind === 'else' ? null : null);
    if (f && f.kind === 'if' && f.ifValue === undefined) lastIf = undefined;
  }

  function runStatement(text, line) {
    const sw = stack[stack.length - 1];
    if (sw && sw.kind === 'switch') {
      const label = /^case\s+(.+):$/s.exec(text);
      if (label) {
        if (sw.switchValue !== undefined && !sw.done) {
          if (constOf(label[1], scope) === sw.switchValue) sw.matched = true;
        }
        return;
      }
      if (/^default\s*:$/.test(text)) {
        if (sw.switchValue !== undefined && !sw.done) sw.matched = true;
        return;
      }
      const caseLive = sw.switchValue === undefined || (sw.matched && !sw.done);
      if (/^break$/.test(text)) { if (sw.matched && sw.switchValue !== undefined) sw.done = true; return; }
      if (!caseLive) return;
    }
    if (!isLive()) return;

    // brace-less control flow: "if (c) stmt", "else stmt", "for (...) stmt", "while (...) stmt"
    const header = leadingHeader(text);
    if (header) {
      // allowlist guard: if (!ALLOWED.contains(f)) return;  -> f is safe from here on
      const g = /^if\s*\((.*)\)$/s.exec(header.head);
      const guarded = g && /^(return|throw)\b/.test(header.rest) ? guardedVar(g[1]) : null;
      if (guarded && scope.taint.has(guarded)) {
        scope.taint.set(guarded, { safe: new Set(ALL_CATEGORIES) });
        return;
      }
      openFrame(header.head);
      runStatement(header.rest, line);
      closeFrame();
      return;
    }

    // track whether a guard block does nothing but exit
    const top = stack[stack.length - 1];
    if (top && top.guard) {
      if (/^(return|throw)\b/.test(text)) top.sawExit = true;
      else top.onlyExits = false;
    }

    // return
    const ret = /^return\b(.*)$/s.exec(text);
    if (ret) {
      returnTaint = inConditional() ? merge(returnTaint, exprTaint(ret[1], scope, summaries)) : merge(returnTaint, exprTaint(ret[1], scope, summaries));
      checkSinks(text, line);
      return;
    }

    // collections: declarations
    const decl = /^(?:final\s+)?([\w.$]+)(\s*<[^=]*>)?\s+([A-Za-z_$][\w$]*)\s*=\s*new\s+([\w.$]+)/.exec(text);
    if (decl) {
      const kind = decl[4];
      if (/Map$/.test(kind)) scope.maps.set(decl[3], new Map());
      if (/List$|ArrayList$|LinkedList$|Vector$|Stack$/.test(kind)) scope.lists.set(decl[3], []);
    }

    // collection mutation
    let m;
    if ((m = /^([A-Za-z_$][\w$]*)\s*\.\s*put\s*\(/.exec(text)) && scope.maps.has(m[1])) {
      const args = callArgs(text, text.indexOf('(', m[0].length - 1));
      const key = constOf(args[0] || '', scope);
      const t = exprTaint(args.slice(1).join(','), scope, summaries);
      const map = scope.maps.get(m[1]);
      if (inConditional()) map.set(key === undefined ? '*' : String(key), merge(map.get(key === undefined ? '*' : String(key)) || null, t));
      else map.set(key === undefined ? '*' : String(key), t);
      checkSinks(text, line);
      return;
    }
    if ((m = /^([A-Za-z_$][\w$]*)\s*\.\s*(add|addElement|push|offer|addLast|addFirst)\s*\(/.exec(text)) && scope.lists.has(m[1])) {
      const args = callArgs(text, text.indexOf('(', m[0].length - 1));
      const list = scope.lists.get(m[1]);
      if (args.length === 2 && /add$/.test(m[2])) {
        const idx = constOf(args[0], scope);
        const t = exprTaint(args[1], scope, summaries);
        if (typeof idx === 'number') list.splice(idx, 0, t); else list.push(t);
      } else {
        const t = exprTaint(args.join(','), scope, summaries);
        if (m[2] === 'addFirst') list.unshift(t); else list.push(t);
      }
      return;
    }
    if ((m = /^([A-Za-z_$][\w$]*)\s*\.\s*remove\s*\(/.exec(text)) && scope.lists.has(m[1])) {
      const args = callArgs(text, text.indexOf('(', m[0].length - 1));
      const idx = constOf(args[0] || '', scope);
      if (typeof idx === 'number') scope.lists.get(m[1]).splice(idx, 1);
      return;
    }
    // builders and other receivers: sb.append(x), x.add(y) on unknown types
    if ((m = /^([A-Za-z_$][\w$]*)\s*\.\s*(append|insert|add|addAll|put|putAll|set|replace|setLength|write|print|println)\s*\(/.exec(text)) && !/getWriter/.test(text)) {
      const t = exprTaint(text.slice(m[0].length - 1), scope, summaries);
      if (t) scope.taint.set(m[1], merge(scope.taint.get(m[1]) || null, t) || t);
      checkSinks(text, line);
      return;
    }

    // assignment / declaration with initializer
    const asg = /^(?:final\s+)?(?:[\w.$]+(?:\s*<[^=]*>)?(?:\s*\[\s*\])*\s+)?([A-Za-z_$][\w$]*)(\s*\[[^\]]*\])?\s*(\+=|=)(?!=)\s*(.+)$/s.exec(text);
    if (asg) {
      const [, name, index, op, rhs] = asg;
      const t = exprTaint(rhs, scope, summaries);
      if (op === '+=' || index) {
        if (t) scope.taint.set(name, merge(scope.taint.get(name) || null, t) || t);
        scope.consts.delete(name);
      } else {
        assign(name, t, rhs);
      }
      checkSinks(rhs, line);
      return;
    }

    // plain declaration without initializer: "String bar"
    if (DECL_TYPES.test(text) && !/[=(]/.test(text)) {
      const name = text.split(/\s+/).pop();
      if (!inConditional()) { scope.taint.delete(name); scope.consts.delete(name); }
      return;
    }

    // a bare call to a helper method: evaluate it so sinks inside the helper are checked
    if (/\b([A-Za-z_$][\w$]*)\s*\(/.test(text)) exprTaint(text, scope, summaries);
    checkSinks(text, line);
  }

  for (const item of items) {
    if (item.kind === 'open') {
      // sinks can sit in block headers: try (FileInputStream f = new FileInputStream(x)) {, if (stmt.execute(sql)) {
      if (isLive()) checkSinks(item.text, item.line);
      openFrame(item.text);
      continue;
    }
    if (item.kind === 'close') { closeFrame(); continue; }
    runStatement(item.text, item.line);
  }
  return { findings, returnTaint };
}

const SPRING_PARAM = /@(RequestParam|PathVariable|RequestBody|RequestHeader|CookieValue|ModelAttribute|MatrixVariable)\b/;

/** Split a parameter list on top-level commas (annotations may contain commas). */
function splitParams(decl) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const c of decl) {
    if (c === '(' || c === '<') depth++;
    if (c === ')' || c === '>') depth--;
    if (c === ',' && depth === 0) { out.push(cur); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim()) out.push(cur);
  return out.map(p => p.trim()).filter(Boolean);
}

/** Split scanned items into methods: { name, params: [names], body: items, header } */
function splitMethods(items) {
  const methods = [];
  const depthStack = [];
  let current = null;
  let depth = 0;
  for (const item of items) {
    if (item.kind === 'open') {
      depth++;
      const sig = /(?:public|private|protected|static|final|synchronized|\s)*[\w.$<>\[\],\s]+?\s+([A-Za-z_$][\w$]*)\s*\(((?:[^()]|\([^()]*\))*)\)\s*(throws\s+[\w.,\s]+)?$/s.exec(item.text);
      if (!current && sig && !/^(if|for|while|switch|catch|else|try|do|synchronized)\b/.test(item.text) && !/\bnew\b/.test(item.text)) {
        const params = splitParams(sig[2]).map(p => p.split(/\s+/).pop());
        current = { name: sig[1], params, paramDecl: sig[2], body: [], startDepth: depth, line: item.line };
        continue;
      }
      if (current) current.body.push(item);
      depthStack.push(depth);
      continue;
    }
    if (item.kind === 'close') {
      if (current && depth === current.startDepth) { methods.push(current); current = null; }
      else if (current) current.body.push(item);
      depth--;
      continue;
    }
    if (current) current.body.push(item);
  }
  return methods;
}

/**
 * Run the taint scanner on Java source.
 * @returns {{ category: string, line: number }[]} one entry per (category, line)
 */
export function scanJavaTaint(code) {
  const items = scanStatements(stripComments(code));
  const methods = splitMethods(items);
  const isServlet = m => /HttpServletRequest/.test(m.paramDecl) && /^(doGet|doPost|doPut|doDelete|doHead|doOptions|service)$/.test(m.name);
  const isSpring = m => SPRING_PARAM.test(m.paramDecl);
  const entryPoints = methods.filter(m => isServlet(m) || isSpring(m));
  const helpers = methods.filter(m => !entryPoints.includes(m));
  const findings = [];

  // Summaries: how each helper's return value depends on its arguments
  const summaries = new Map();
  for (let pass = 0; pass < 2; pass++) {
    for (const h of helpers) {
      const name = h.name;
      const body = h.body;
      const params = h.params;
      summaries.set(name, (argTaints) => {
        const scope = new Scope();
        params.forEach((p, i) => { if (argTaints[i]) scope.taint.set(p, argTaints[i]); });
        // request objects passed in keep their source-ness via SOURCE_RE
        const result = analyzeBody(body, scope, new Map([...summaries].filter(([n]) => n !== name)));
        // sinks inside the helper, reached with the caller's tainted arguments
        if (argTaints.some(Boolean)) findings.push(...result.findings);
        return result.returnTaint;
      });
    }
  }

  for (const ep of entryPoints) {
    const scope = new Scope();
    // Spring: parameters bound from the request are user input
    splitParams(ep.paramDecl).forEach(p => {
      if (SPRING_PARAM.test(p)) scope.taint.set(p.trim().split(/\s+/).pop(), TAINT());
    });
    findings.push(...analyzeBody(ep.body, scope, summaries).findings);
  }
  const seen = new Set();
  return findings.filter(f => {
    const k = `${f.category}:${f.line}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
