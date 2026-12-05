// ═══════════════════════════════════════════════════════════════════════════════
// OWASP BENCHMARK CARD — homepage summary of how the security engine scores on
// the OWASP Benchmark. Data: src/data/owasp-benchmark.json, regenerated with
//   npm run bench:owasp -- --update-site
// ═══════════════════════════════════════════════════════════════════════════════

import { useState } from "react";
import benchmark from '../data/owasp-benchmark.json';

const pct = n => `${Math.round(n * 1000) / 10}%`;

function Bar({ value, color }) {
  return (
    <div style={{ height:6, background:"rgba(255,255,255,0.08)", borderRadius:3, overflow:"hidden" }}>
      <div style={{ width:`${Math.max(0, Math.min(1, value)) * 100}%`, height:"100%", background:color }} />
    </div>
  );
}

export function BenchmarkCard() {
  const [open, setOpen] = useState(false);
  const scoreColor = benchmark.score >= 0.5 ? "#34d399" : benchmark.score >= 0.2 ? "#fbbf24" : "#f87171";

  return (
    <section style={{
      marginBottom:32,
      padding:24,
      background:"rgba(255,255,255,0.03)",
      border:"1px solid rgba(255,255,255,0.12)",
      borderRadius:8
    }}>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", flexWrap:"wrap", gap:16 }}>
        <div style={{ maxWidth:640 }}>
          <div style={{ fontSize:11, fontWeight:600, color:"#93c5fd", letterSpacing:"1.2px", textTransform:"uppercase", marginBottom:8 }}>
            Accuracy check
          </div>
          <h2 style={{ fontSize:20, fontWeight:600, color:"#ffffff", margin:"0 0 8px 0" }}>
            OWASP Benchmark score
          </h2>
          <p style={{ fontSize:14, color:"#d1d5db", lineHeight:1.6, margin:0 }}>
            The security mode is tested against the{" "}
            <a href="https://owasp.org/www-project-benchmark/" target="_blank" rel="noreferrer" style={{ color:"#93c5fd" }}>
              OWASP Benchmark
            </a>{" "}
            ({benchmark.testCases.toLocaleString()} Java test cases, half real vulnerabilities and half safe look-alikes).
            Score = true positive rate − false positive rate, so random guessing scores 0%.
          </p>
        </div>
        <div style={{ textAlign:"right" }}>
          <div style={{ fontSize:40, fontWeight:700, color:scoreColor, lineHeight:1 }}>{pct(benchmark.score)}</div>
          <div style={{ fontSize:12, color:"#d1d5db", marginTop:6 }}>
            TPR {pct(benchmark.tpr)} · FPR {pct(benchmark.fpr)}
          </div>
          <div style={{ fontSize:11, color:"#9ca3af", marginTop:4 }}>Measured {benchmark.generatedAt}</div>
        </div>
      </div>

      <button
        onClick={() => setOpen(!open)}
        style={{
          marginTop:16,
          padding:"8px 14px",
          background:"rgba(255,255,255,0.05)",
          border:"1px solid rgba(255,255,255,0.15)",
          borderRadius:6,
          color:"#e5e7eb",
          fontSize:13,
          cursor:"pointer",
          fontFamily:"inherit"
        }}
      >
        {open ? "Hide" : "Show"} per-category results {open ? "▲" : "▼"}
      </button>

      {open && (
        <div style={{ marginTop:16, display:"grid", gridTemplateColumns:"repeat(auto-fill, minmax(240px, 1fr))", gap:12 }}>
          {benchmark.categories.map(c => (
            <div key={c.key} style={{ padding:12, background:"rgba(0,0,0,0.35)", border:"1px solid rgba(255,255,255,0.1)", borderRadius:6 }}>
              <div style={{ display:"flex", justifyContent:"space-between", marginBottom:8 }}>
                <span style={{ fontSize:13, fontWeight:600, color:"#ffffff" }}>{c.name}</span>
                <span style={{ fontSize:12, color:"#d1d5db", fontFamily:"'JetBrains Mono', monospace" }}>CWE-{c.cwe}</span>
              </div>
              <div style={{ fontSize:11, color:"#d1d5db", marginBottom:4 }}>Detected {c.tp}/{c.tp + c.fn} real ({pct(c.tpr)})</div>
              <Bar value={c.tpr} color="#34d399" />
              <div style={{ fontSize:11, color:"#d1d5db", margin:"8px 0 4px" }}>False alarms {c.fp}/{c.fp + c.tn} safe ({pct(c.fpr)})</div>
              <Bar value={c.fpr} color="#f87171" />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
