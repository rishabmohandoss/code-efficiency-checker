// ═══════════════════════════════════════════════════════════════════════════════
// "TRY OWASP BENCHMARK" PANEL — dropdown next to "Try Example".
// "Run OWASP Benchmark" downloads the official test cases from GitHub and
// scores the security engine on them live in the browser, with progress.
// Each category also offers a Benchmark-style vulnerable / safe sample to load.
// ═══════════════════════════════════════════════════════════════════════════════

import { useEffect, useRef, useState } from "react";
import benchmark from '../data/owasp-benchmark.json';
import { BENCHMARK_SAMPLES } from '../utils/owaspBenchmarkSamples.js';
import { BENCHMARK_CATEGORIES } from '../analysis/owasp.js';
import { runLiveBenchmark, emptyCounts } from '../utils/liveBenchmark.js';

const pct = n => `${Math.round(n * 1000) / 10}%`;

function Bar({ value, color, height = 5 }) {
  return (
    <div style={{ height, background:"rgba(255,255,255,0.08)", borderRadius:3, overflow:"hidden" }}>
      <div style={{ width:`${Math.max(0, Math.min(1, value)) * 100}%`, height:"100%", background:color, transition:"width 0.15s linear" }} />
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

function Spinner() {
  return (
    <span style={{
      display:"inline-block",
      width:14,
      height:14,
      border:"2px solid rgba(251, 191, 36, 0.3)",
      borderTopColor:"#fbbf24",
      borderRadius:"50%",
      animation:"benchSpin 0.8s linear infinite",
      verticalAlign:"-2px",
      marginRight:8
    }} />
  );
}

const scoreColor = s => s >= 0.5 ? "#34d399" : s >= 0.2 ? "#fbbf24" : "#f87171";

/**
 * @param {{ onLoad: (code: string, meta: { category: string, vulnerable: boolean }) => void }} props
 */
export function BenchmarkPanel({ onLoad }) {
  // status: idle | running | done | error
  const [status, setStatus] = useState("idle");
  const [progress, setProgress] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const abortRef = useRef(null);

  // Stop downloading if the panel is closed mid-run
  useEffect(() => () => abortRef.current && abortRef.current.abort(), []);

  const run = async () => {
    abortRef.current && abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setStatus("running");
    setResult(null);
    setError("");
    setProgress({ phase: "download", done: 0, total: benchmark.testCases, counts: emptyCounts(), errors: 0 });
    try {
      const r = await runLiveBenchmark({
        signal: controller.signal,
        onProgress: p => setProgress({ ...p, counts: structuredClone(p.counts) }),
      });
      setResult(r);
      setStatus("done");
    } catch (err) {
      if (err.name === "AbortError") return;
      setError(err.message || "The benchmark could not be downloaded.");
      setStatus("error");
    }
  };

  const cancel = () => {
    abortRef.current && abortRef.current.abort();
    setStatus("idle");
    setProgress(null);
  };

  const counts = result
    ? Object.fromEntries(result.categories.map(c => [c.key, c]))
    : progress?.counts || null;
  const fraction = progress && progress.total ? progress.done / progress.total : 0;

  return (
    <div style={{
      marginBottom:16,
      padding:16,
      background:"rgba(0,0,0,0.5)",
      border:"1px solid rgba(245, 158, 11, 0.3)",
      borderRadius:6
    }}>
      <style>{`@keyframes benchSpin { to { transform: rotate(360deg); } }`}</style>

      {/* Intro + score */}
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", flexWrap:"wrap", gap:12, marginBottom:14 }}>
        <div style={{ flex:"1 1 420px" }}>
          <div style={{ fontSize:15, fontWeight:600, color:"#ffffff", marginBottom:6 }}>
            OWASP Benchmark (Java v1.2)
          </div>
          <p style={{ fontSize:13, color:"#d1d5db", lineHeight:1.6, margin:0 }}>
            The{" "}
            <a href="https://owasp.org/www-project-benchmark/" target="_blank" rel="noreferrer" style={{ color:"#fcd34d" }}>
              OWASP Benchmark
            </a>{" "}
            is {benchmark.testCases.toLocaleString()} Java test cases: real vulnerabilities plus safe look-alikes.
            Running it downloads every test case from GitHub and checks it with the security engine in your browser.
            Score = detection rate − false alarm rate, so guessing scores 0%.
          </p>
        </div>
        <div style={{ textAlign:"right", minWidth:170 }}>
          {status === "done" && result ? (
            <>
              <div style={{ fontSize:32, fontWeight:700, color:scoreColor(result.score), lineHeight:1 }}>{pct(result.score)}</div>
              <div style={{ fontSize:12, color:"#d1d5db", marginTop:6 }}>
                Detection {pct(result.tpr)} · False alarms {pct(result.fpr)}
              </div>
              <div style={{ fontSize:11, color:"#9ca3af", marginTop:2 }}>
                {result.total.toLocaleString()} tests in {result.seconds.toFixed(1)}s, just now
              </div>
            </>
          ) : status === "running" ? (
            <>
              <div style={{ fontSize:32, fontWeight:700, color:"#fbbf24", lineHeight:1 }}>{Math.floor(fraction * 100)}%</div>
              <div style={{ fontSize:12, color:"#d1d5db", marginTop:6 }}>Running…</div>
            </>
          ) : (
            <>
              <div style={{ fontSize:20, fontWeight:600, color:"#9ca3af", lineHeight:1.2 }}>Not run yet</div>
              <div style={{ fontSize:12, color:"#9ca3af", marginTop:6 }}>Run the benchmark to see the score</div>
            </>
          )}
        </div>
      </div>

      {/* Run control + progress */}
      <div style={{
        marginBottom:14,
        padding:12,
        background:"rgba(245, 158, 11, 0.06)",
        border:"1px solid rgba(245, 158, 11, 0.25)",
        borderRadius:6
      }}>
        <div style={{ display:"flex", alignItems:"center", flexWrap:"wrap", gap:12 }}>
          {status === "running" ? (
            <button
              onClick={cancel}
              style={{
                padding:"10px 18px", background:"transparent", border:"1px solid rgba(245, 158, 11, 0.5)",
                borderRadius:6, color:"#fbbf24", fontSize:14, fontWeight:600, cursor:"pointer", fontFamily:"inherit", whiteSpace:"nowrap"
              }}
            >
              Cancel
            </button>
          ) : (
            <button
              onClick={run}
              style={{
                padding:"10px 18px", background:"#f59e0b", border:"none", borderRadius:6, color:"#111827",
                fontSize:14, fontWeight:600, cursor:"pointer", fontFamily:"inherit", whiteSpace:"nowrap"
              }}
              onMouseOver={(e) => e.currentTarget.style.background = "#fbbf24"}
              onMouseOut={(e) => e.currentTarget.style.background = "#f59e0b"}
            >
              {status === "done" || status === "error" ? "Run again" : `Run OWASP Benchmark (${benchmark.testCases.toLocaleString()} tests)`}
            </button>
          )}

          <div style={{ fontSize:13, color:"#e5e7eb", lineHeight:1.5, flex:"1 1 300px" }}>
            {status === "idle" && "Takes about 20–60 seconds depending on your connection."}
            {status === "running" && progress && (
              progress.phase === "download"
                ? <><Spinner />Downloading the test list from GitHub…</>
                : <><Spinner />Analyzing {progress.done.toLocaleString()} / {progress.total.toLocaleString()}
                    <span style={{ color:"#9ca3af", fontFamily:"'JetBrains Mono', monospace", fontSize:12 }}>  {progress.current}</span></>
            )}
            {status === "done" && result && (
              <>
                <strong style={{ color:"#ffffff" }}>Finished.</strong>{" "}
                {result.categories.reduce((s, c) => s + c.tp, 0).toLocaleString()} of {result.categories.reduce((s, c) => s + c.tp + c.fn, 0).toLocaleString()} real vulnerabilities found,{" "}
                {result.categories.reduce((s, c) => s + c.fp, 0).toLocaleString()} false alarms on {result.categories.reduce((s, c) => s + c.fp + c.tn, 0).toLocaleString()} safe cases.
                {result.errors > 0 && <span style={{ color:"#fca5a5" }}> {result.errors} test files could not be downloaded and were skipped.</span>}
              </>
            )}
            {status === "error" && <span style={{ color:"#fca5a5" }}>Could not run the benchmark: {error}</span>}
          </div>
        </div>
        {status === "running" && (
          <div style={{ marginTop:10 }}>
            <Bar value={fraction} color="#f59e0b" height={6} />
          </div>
        )}
      </div>

      {/* Category cards */}
      <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill, minmax(230px, 1fr))", gap:8 }}>
        {Object.entries(BENCHMARK_CATEGORIES).map(([key, cat]) => {
          const c = counts?.[key];
          const real = c ? c.tp + c.fn : 0;
          const safe = c ? c.fp + c.tn : 0;
          const sample = BENCHMARK_SAMPLES[key];
          return (
            <div key={key} style={{ padding:12, background:"rgba(245, 158, 11, 0.05)", border:"1px solid rgba(245, 158, 11, 0.18)", borderRadius:6 }}>
              <div style={{ display:"flex", justifyContent:"space-between", gap:8, marginBottom:8 }}>
                <span style={{ fontSize:13, fontWeight:600, color:"#ffffff" }}>{cat.name}</span>
                <span style={{ fontSize:11, color:"#d1d5db", fontFamily:"'JetBrains Mono', monospace" }}>CWE-{cat.cwe}</span>
              </div>
              {c && (real + safe) > 0 ? (
                <>
                  <div style={{ fontSize:11, color:"#d1d5db", marginBottom:3 }}>
                    Detected {c.tp}/{real} real ({pct(real ? c.tp / real : 0)})
                  </div>
                  <Bar value={real ? c.tp / real : 0} color="#34d399" />
                  <div style={{ fontSize:11, color:"#d1d5db", margin:"6px 0 3px" }}>
                    False alarms {c.fp}/{safe} safe ({pct(safe ? c.fp / safe : 0)})
                  </div>
                  <Bar value={safe ? c.fp / safe : 0} color="#f87171" />
                  {status === "running" && c.total > 0 && (
                    <div style={{ fontSize:10, color:"#9ca3af", marginTop:6 }}>{real + safe} of {c.total} checked</div>
                  )}
                </>
              ) : (
                <div style={{ fontSize:12, color:"#9ca3af", padding:"10px 0 4px" }}>
                  {status === "running" ? "Waiting…" : "No results yet"}
                </div>
              )}
              {sample && (
                <div style={{ display:"flex", gap:6, marginTop:10 }}>
                  <LoadButton label="Load vulnerable" color="#fca5a5" rgb="239, 68, 68"
                    onClick={() => onLoad(sample.vulnerable, { category: key, vulnerable: true })} />
                  <LoadButton label="Load safe" color="#6ee7b7" rgb="16, 185, 129"
                    onClick={() => onLoad(sample.safe, { category: key, vulnerable: false })} />
                </div>
              )}
            </div>
          );
        })}
      </div>

      <p style={{ fontSize:11, color:"#9ca3af", margin:"12px 0 0 0", lineHeight:1.5 }}>
        Test cases come from the official OWASP BenchmarkJava repository on GitHub (pinned version) and are only read in your browser.
        The load buttons open short samples written in the Benchmark's style for this site.
        The Benchmark is built from a fixed set of code patterns, so real-world projects will see lower accuracy, especially for code outside Java servlets and Spring controllers.
      </p>
    </div>
  );
}
