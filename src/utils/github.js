// ═══════════════════════════════════════════════════════════════════════════════
// GITHUB INTEGRATION — fetch files/repos from GitHub and run the analyzers.
// No React dependencies: used by the web UI (src/App.jsx) and the CLI (scripts/scan.js).
// Uses the global fetch/AbortController/TextDecoder/atob (browser or Node 18+).
// ═══════════════════════════════════════════════════════════════════════════════

import {
  EXT_LANG,
  MAX_GITHUB_FILE_SIZE,
  MAX_REPO_FILES,
  GITHUB_TIMEOUT,
  GITHUB_REPO_TIMEOUT,
} from '../config/constants.js';
import { runAnalysis } from '../analysis/engine.js';
import { runSecurityAnalysis } from '../analysis/security-engine.js';

// Parse GitHub URL to extract owner, repo, branch, path
export function parseGitHubUrl(url) {
  // Strip query strings, hash fragments, and trailing slashes before parsing
  const cleaned = url.trim().split(/[?#]/)[0].replace(/\/+$/, "");
  const match = cleaned.match(/github\.com\/([^\/]+)\/([^\/]+)(?:\/(?:blob|tree)\/([^\/]+)(?:\/(.+))?)?/);
  if (!match) return null;

  let [, owner, repo, branch, path] = match;
  repo = repo.replace(/\.git$/, ""); // handle clone-style URLs
  const isRepoUrl = !path || path.trim() === "";

  // branch is null when not present in the URL; the real default branch
  // (main, master, etc.) is resolved via the API instead of assuming "main"
  return { owner, repo, branch: branch || null, path, isRepoUrl };
}

// Decode base64 as UTF-8 (bare atob() mangles any non-ASCII source code)
export function decodeBase64Utf8(b64) {
  const binary = atob(b64.replace(/\s/g, ""));
  const bytes = Uint8Array.from(binary, ch => ch.charCodeAt(0));
  return new TextDecoder("utf-8").decode(bytes);
}

// fetch() with a timeout layered on top of the caller's abort signal
export async function fetchWithTimeout(url, signal, timeoutMs = GITHUB_TIMEOUT) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener("abort", onAbort, { once: true });
  }
  try {
    return await fetch(url, { signal: controller.signal });
  } catch (err) {
    // Distinguish caller-cancel from timeout so the UI message is accurate
    if (err.name === "AbortError" && !(signal && signal.aborted)) {
      throw new Error(`Request timed out after ${timeoutMs / 1000}s`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener("abort", onAbort);
  }
}

// Turn GitHub API failures into actionable error messages
export function githubApiError(res) {
  if ((res.status === 403 || res.status === 429) && res.headers.get("x-ratelimit-remaining") === "0") {
    const reset = res.headers.get("x-ratelimit-reset");
    const when = reset ? new Date(Number(reset) * 1000).toLocaleTimeString() : "later";
    return new Error(`GitHub API rate limit reached (60 requests/hour for unauthenticated use). Try again after ${when}.`);
  }
  if (res.status === 404) {
    return new Error("Repository, branch, or file not found. Check the URL (private repos are not supported).");
  }
  return new Error(`GitHub API error: ${res.status} ${res.statusText}`);
}

// Resolve the repo's actual default branch when the URL doesn't specify one
export async function resolveBranch(info, signal) {
  if (info.branch) return info.branch;
  const res = await fetchWithTimeout(`https://api.github.com/repos/${info.owner}/${info.repo}`, signal);
  if (!res.ok) throw githubApiError(res);
  const data = await res.json();
  return data.default_branch || "main";
}

// Fetch content of a single file from GitHub.
// Uses raw.githubusercontent.com first (no API rate limit, no base64),
// falling back to the contents API if that fails.
export async function fetchGitHubFile(info, signal) {
  const { owner, repo, path } = info;
  const branch = await resolveBranch(info, signal);

  const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(branch)}/${path}`;
  try {
    const rawRes = await fetchWithTimeout(rawUrl, signal);
    if (rawRes.ok) return await rawRes.text();
  } catch (err) {
    if (err.name === "AbortError") throw err;
    // fall through to the API
  }

  const apiUrl = `https://api.github.com/repos/${owner}/${repo}/contents/${path}?ref=${encodeURIComponent(branch)}`;
  const res = await fetchWithTimeout(apiUrl, signal);
  if (!res.ok) throw githubApiError(res);

  const data = await res.json();
  if (data.encoding === "base64" && data.content) {
    return decodeBase64Utf8(data.content);
  }
  // The contents API omits content for files over 1MB
  throw new Error("File is too large or has an unexpected encoding");
}

// Fetch repository tree (all files)
export async function fetchGitHubRepoTree(info, signal) {
  const { owner, repo } = info;
  const branch = await resolveBranch(info, signal);
  const apiUrl = `https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`;

  const res = await fetchWithTimeout(apiUrl, signal, GITHUB_REPO_TIMEOUT);
  if (!res.ok) throw githubApiError(res);

  const data = await res.json();

  // Filter for code files only
  const codeExtensions = Object.keys(EXT_LANG);
  const ignoredPaths = ['node_modules/', '.git/', 'dist/', 'build/', 'vendor/', 'test/', 'tests/', '__pycache__/'];

  const codeFiles = data.tree
    .filter(item => {
      if (item.type !== 'blob') return false;
      if (typeof item.size === 'number' && item.size > MAX_GITHUB_FILE_SIZE) return false;
      if (ignoredPaths.some(p => item.path.includes(p))) return false;
      const ext = item.path.split('.').pop().toLowerCase();
      return codeExtensions.includes(ext);
    })
    .slice(0, MAX_REPO_FILES);

  return { files: codeFiles, branch, truncated: Boolean(data.truncated) };
}

// Analyze entire repository (files fetched from raw.githubusercontent.com
// in small parallel batches — avoids burning the 60/hr API quota on content)
export async function analyzeGitHubRepository(info, onProgress, signal, analysisMode = "performance") {
  const { files, branch, truncated } = await fetchGitHubRepoTree(info, signal);
  const results = new Array(files.length);
  const BATCH_SIZE = 5;
  let completed = 0;

  const analyzeOne = async (file, index) => {
    try {
      const rawUrl = `https://raw.githubusercontent.com/${info.owner}/${info.repo}/${encodeURIComponent(branch)}/${file.path}`;
      const res = await fetchWithTimeout(rawUrl, signal);
      if (!res.ok) throw new Error(`Failed to fetch (${res.status})`);
      const content = await res.text();

      const ext = file.path.split('.').pop().toLowerCase();
      const language = EXT_LANG[ext] || 'javascript';

      // "owasp" mode reuses the security engine (findings carry CWE/OWASP tags)
      const analysis = analysisMode === "security" || analysisMode === "owasp"
        ? runSecurityAnalysis(content, language)
        : runAnalysis(content, language);

      results[index] = { path: file.path, language, analysis, size: file.size };
    } catch (err) {
      if (err.name === "AbortError") throw err;
      results[index] = { path: file.path, error: err.message };
    } finally {
      completed++;
      onProgress && onProgress({ current: completed, total: files.length, file: file.path });
    }
  };

  for (let i = 0; i < files.length; i += BATCH_SIZE) {
    const batch = files.slice(i, i + BATCH_SIZE).map((file, j) => analyzeOne(file, i + j));
    await Promise.all(batch);
  }

  return {
    repoName: `${info.owner}/${info.repo}`,
    results,
    truncated
  };
}
