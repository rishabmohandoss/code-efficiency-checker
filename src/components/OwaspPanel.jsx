// ═══════════════════════════════════════════════════════════════════════════════
// OWASP TOP 10 CHECKLIST — shows which 2021 categories have findings
// ═══════════════════════════════════════════════════════════════════════════════

import { buildOwaspReport } from '../analysis/owasp.js';

const STATUS_STYLE = {
  fail:      { label: "Issues found",   color: "#f87171", bg: "rgba(239, 68, 68, 0.08)",  border: "rgba(239, 68, 68, 0.35)" },
  pass:      { label: "No issues",      color: "#34d399", bg: "rgba(16, 185, 129, 0.06)", border: "rgba(16, 185, 129, 0.3)" },
  uncovered: { label: "Not checked",    color: "#9ca3af", bg: "rgba(255,255,255,0.03)",   border: "rgba(255,255,255,0.12)" },
};

/**
 * @param {{ issues: object[], title?: string }} props
 *   issues — security findings (each may carry `owasp` and `cwe`)
 */
export function OwaspPanel({ issues, title = "OWASP Top 10 (2021) Check" }) {
  const report = buildOwaspReport({ allIssues: issues });

  return (
    <div style={{
      marginBottom:24,
      padding:20,
      background:"rgba(255,255,255,0.03)",
      border:"1px solid rgba(255,255,255,0.12)",
      borderRadius:8
    }}>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"baseline", flexWrap:"wrap", gap:8, marginBottom:16 }}>
        <h3 style={{ fontSize:20, fontWeight:600, margin:0, color:"#ffffff" }}>{title}</h3>
        <div style={{ fontSize:13, color:"#d1d5db" }}>
          <span style={{ color: STATUS_STYLE.fail.color, fontWeight:600 }}>{report.failed} with issues</span>
          {" · "}
          <span style={{ color: STATUS_STYLE.pass.color, fontWeight:600 }}>{report.passed} clear</span>
          {report.uncovered > 0 && <>{" · "}<span>{report.uncovered} not checked</span></>}
        </div>
      </div>

      <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill, minmax(260px, 1fr))", gap:10 }}>
        {report.categories.map(cat => {
          const s = STATUS_STYLE[cat.status];
          const cwes = [...new Set(cat.findings.map(f => f.cwe).filter(Boolean))];
          return (
            <div key={cat.id} style={{ padding:14, background:s.bg, border:`1px solid ${s.border}`, borderRadius:6 }}>
              <div style={{ display:"flex", justifyContent:"space-between", gap:8, marginBottom:6 }}>
                <span style={{ fontSize:12, fontWeight:700, color:"#ffffff", fontFamily:"'JetBrains Mono', monospace" }}>{cat.id}</span>
                <span style={{ fontSize:11, fontWeight:600, color:s.color, textTransform:"uppercase", letterSpacing:"0.5px" }}>
                  {cat.status === 'fail' ? `${cat.findings.length} issue${cat.findings.length > 1 ? 's' : ''}` : s.label}
                </span>
              </div>
              <div style={{ fontSize:14, fontWeight:500, color:"#e5e7eb", lineHeight:1.4 }}>{cat.name}</div>
              {cwes.length > 0 && (
                <div style={{ marginTop:6, fontSize:12, color:"#d1d5db", fontFamily:"'JetBrains Mono', monospace" }}>
                  {cwes.map(c => `CWE-${c}`).join(", ")}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <p style={{ fontSize:12, color:"#9ca3af", margin:"14px 0 0 0", lineHeight:1.5 }}>
        "No issues" means none of this tool's pattern rules matched — not a guarantee the code is safe.
        See the OWASP Benchmark results below for how accurate these rules are.
      </p>
    </div>
  );
}

/** Small "CWE-89 · A03" tag for an issue card. */
export function CweTag({ issue }) {
  if (!issue?.cwe) return null;
  return (
    <span style={{
      display:"inline-block",
      marginBottom:10,
      padding:"2px 8px",
      background:"rgba(255,255,255,0.06)",
      border:"1px solid rgba(255,255,255,0.15)",
      borderRadius:4,
      fontSize:11,
      color:"#e5e7eb",
      fontFamily:"'JetBrains Mono', monospace"
    }}>
      CWE-{issue.cwe}{issue.owasp ? ` · OWASP ${issue.owasp}` : ''}
    </span>
  );
}
