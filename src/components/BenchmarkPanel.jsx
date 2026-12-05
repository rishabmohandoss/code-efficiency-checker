// ═══════════════════════════════════════════════════════════════════════════════
// "TRY OWASP BENCHMARK" PANEL — dropdown next to "Try Example".
// Shows the engine's OWASP Benchmark score and lets the user load a
// Benchmark-style vulnerable or safe Java test case for each category.
// Score data: src/data/owasp-benchmark.json (npm run bench:owasp -- --update-site)
// ═══════════════════════════════════════════════════════════════════════════════

import { useState } from "react";
import benchmark from '../data/owasp-benchmark.json';
import { BENCHMARK_SAMPLES, runBenchmarkSamples } from '../utils/owaspBenchmarkSamples.js';
import { runSecurityAnalysis } from '../analysis/security-engine.js';
import { BENCHMARK_CATEGORIES } from '../analysis/owasp.js';

const pct = n => `${Math.round(n * 1000) / 10}%`;

function Bar({ value, color }) {
  return (
    <div style={{ height:5, background:"rgba(255,255,255,0.08)", borderRadius:3, overflow:"hidden" }}>
      <div style={{ width:`${Math.max(0, Math.min(1, value)) * 100}%`, height:"100%", background:color }} />
    </div>
  );
}

function LoadButton({ label, color, rgb, onClick }) {
  return (
    <button
      onClick={onClick}
      style={{
        flex:1,
        padding:"6px 8px",
        background:`rgba(${rgb}, 0.1)`,
        border:`1px solid rgba(${rgb}, 0.35)`,
        borderRadius:4,
        color,
        fontSize:12,
        fontWeight:500,
        cursor:"pointer",
        fontFamily:"inherit"
      }}
      onMouseOver={(e) => e.currentTarget.style.background = `rgba(${rgb}, 0.2)`}
      onMouseOut={(e) => e.currentTarget.style.background = `rgba(${rgb}, 0.1)`}
    >
      {label}
    </button>
  );
}

function Badge({ ok, okText, badText }) {
  return (
    <span style={{
      flex:1,
      textAlign:"center",
      padding:"3px 6px",
      borderRadius:4,
      fontSize:11,
      fontWeight:600,
      background: ok ? "rgba(16, 185, 129, 0.15)" : "rgba(239, 68, 68, 0.15)",
      border: `1px solid ${ok ? "rgba(16, 185, 129, 0.4)" : "rgba(239, 68, 68, 0.4)"}`,
      color: ok ? "#6ee7b7" : "#fca5a5"
    }}>
      {ok ? okText : badText}
    </span>
  );
}

/**
 * @param {{ onLoad: (code: string, meta: { category: string, vulnerable: boolean }) => void }} props
 */
export function BenchmarkPanel({ onLoad }) {
  const [run, setRun] = useState(null);
  const runAll = () => setRun(runBenchmarkSamples(runSecurityAnalysis, BENCHMARK_CATEGORIES));
  const scoreColor = benchmark.score >= 0.5 ? "#34d399" : benchmark.score >= 0.2 ? "#fbbf24" : "#f87171";

  return (
    <div style={{
      marginBottom:16,
      padding:16,
      background:"rgba(0,0,0,0.5)",
      border:"1px solid rgba(245, 158, 11, 0.3)",
      borderRadius:6
    }}>
      {/* Score summary */}
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", flexWrap:"wrap", gap:12, marginBottom:14 }}>
        <div style={{ flex:"1 1 420px" }}>
          <div style={{ fontSize:15, fontWeight:600, color:"#ffffff", marginBottom:6 }}>
            OWASP Benchmark (Java v1.2)
          </div>
          <p style={{ fontSize:13, color:"#d1d5db", lineHeight:1.6, margin:0 }}>
            The security engine is scored against the{" "}
            <a href="https://owasp.org/www-project-benchmark/" target="_blank" rel="noreferrer" style={{ color:"#fcd34d" }}>
              OWASP Benchmark
            </a>{" "}
            ({benchmark.testCases.toLocaleString()} test cases: real vulnerabilities plus safe look-alikes).
            Score = detection rate − false alarm rate, so guessing scores 0%.
            Load a Benchmark-style sample below to see what the engine catches.
          </p>
        </div>
        <div style={{ textAlign:"right" }}>
          <div style={{ fontSize:32, fontWeight:700, color:scoreColor, lineHeight:1 }}>{pct(benchmark.score)}</div>
          <div style={{ fontSize:12, color:"#d1d5db", marginTop:6 }}>
            Detection {pct(benchmark.tpr)} · False alarms {pct(benchmark.fpr)}
          </div>
          <div style={{ fontSize:11, color:"#9ca3af", marginTop:2 }}>Measured {benchmark.generatedAt}</div>
        </div>
      </div>

      {/* Run all samples */}
      <div style={{
        display:"flex",
        alignItems:"center",
        flexWrap:"wrap",
        gap:12,
        marginBottom:14,
        padding:12,
        background:"rgba(245, 158, 11, 0.06)",
        border:"1px solid rgba(245, 158, 11, 0.25)",
        borderRadius:6
      }}>
        <button
          onClick={runAll}
          style={{
            padding:"10px 18px",
            background:"#f59e0b",
            border:"none",
            borderRadius:6,
            color:"#111827",
            fontSize:14,
            fontWeight:600,
            cursor:"pointer",
            fontFamily:"inherit",
            whiteSpace:"nowrap"
          }}
          onMouseOver={(e) => e.currentTarget.style.background = "#fbbf24"}
          onMouseOut={(e) => e.currentTarget.style.background = "#f59e0b"}
        >
          {run ? "Run all samples again" : `Run all ${Object.keys(BENCHMARK_SAMPLES).length * 2} samples`}
        </button>
        {run ? (
          <div style={{ fontSize:13, color:"#e5e7eb", lineHeight:1.5 }}>
            <strong style={{ color:"#ffffff" }}>Samples score {pct(run.score)}</strong>
            {" — "}caught {Math.round(run.tpr * run.total)}/{run.total} vulnerable,{" "}
            {Math.round(run.fpr * run.total)}/{run.total} false alarms on safe code.
          </div>
        ) : (
          <div style={{ fontSize:13, color:"#d1d5db" }}>
            Runs every vulnerable and safe sample below through the security engine at once.
          </div>
        )}
      </div>

      {/* Category cards */}
      <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill, minmax(230px, 1fr))", gap:8 }}>
        {benchmark.categories.map(c => {
          const sample = BENCHMARK_SAMPLES[c.key];
          return (
            <div key={c.key} style={{ padding:12, background:"rgba(245, 158, 11, 0.05)", border:"1px solid rgba(245, 158, 11, 0.18)", borderRadius:6 }}>
              <div style={{ display:"flex", justifyContent:"space-between", gap:8, marginBottom:8 }}>
                <span style={{ fontSize:13, fontWeight:600, color:"#ffffff" }}>{c.name}</span>
                <span style={{ fontSize:11, color:"#d1d5db", fontFamily:"'JetBrains Mono', monospace" }}>CWE-{c.cwe}</span>
              </div>
              <div style={{ fontSize:11, color:"#d1d5db", marginBottom:3 }}>Detected {c.tp}/{c.tp + c.fn} ({pct(c.tpr)})</div>
              <Bar value={c.tpr} color="#34d399" />
              <div style={{ fontSize:11, color:"#d1d5db", margin:"6px 0 3px" }}>False alarms {c.fp}/{c.fp + c.tn} ({pct(c.fpr)})</div>
              <Bar value={c.fpr} color="#f87171" />
              {run?.results[c.key] && (
                <div style={{ marginTop:10 }}>
                  <div style={{ fontSize:11, color:"#d1d5db", marginBottom:4 }}>Sample result</div>
                  <div style={{ display:"flex", gap:6 }}>
                    <Badge ok={run.results[c.key].caught} okText="Vulnerable: caught" badText="Vulnerable: missed" />
                    <Badge ok={!run.results[c.key].falseAlarm} okText="Safe: clean" badText="Safe: false alarm" />
                  </div>
                </div>
              )}
              {sample && (
                <div style={{ display:"flex", gap:6, marginTop:10 }}>
                  <LoadButton label="Load vulnerable" color="#fca5a5" rgb="239, 68, 68"
                    onClick={() => onLoad(sample.vulnerable, { category: c.key, vulnerable: true })} />
                  <LoadButton label="Load safe" color="#6ee7b7" rgb="16, 185, 129"
                    onClick={() => onLoad(sample.safe, { category: c.key, vulnerable: false })} />
                </div>
              )}
            </div>
          );
        })}
      </div>

      <p style={{ fontSize:11, color:"#9ca3af", margin:"12px 0 0 0", lineHeight:1.5 }}>
        Samples are written in the Benchmark's style for this site; the official test suite runs with <code>npm run bench:owasp</code>.
        The Benchmark is built from a fixed set of code patterns, so real-world projects will see lower accuracy, especially for code outside Java servlets and Spring controllers.
      </p>
    </div>
  );
}
