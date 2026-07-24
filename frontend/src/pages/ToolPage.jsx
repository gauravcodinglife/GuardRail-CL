import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import DashboardContent from "../components/DashboardContent.jsx";
import DonutChart from "../components/DonutChart.jsx";
import { buildHunks } from "../lib/patchHunks.js";
import {
  ShieldIcon,
  LayersIcon,
  GithubIcon,
  GitlabIcon,
  TerminalIcon,
  BookIcon,
  UserIcon,
  KeyIcon,
  EyeIcon,
  EyeOffIcon,
  LogOutIcon,
  CheckCircleIcon,
  AlertIcon,
  FolderIcon,
  ArrowRightIcon,
} from "../components/Icons.jsx";

const NAV = [
  { key: "overview", label: "Overview", Icon: LayersIcon },
  { key: "connect", label: "Connect", Icon: GithubIcon },
  { key: "scan", label: "Check pipeline", Icon: TerminalIcon },
  { key: "activity", label: "Activity & policy", Icon: BookIcon },
];

function OverviewSection({ githubStatus, gitlabStatus, feed, onNavigate }) {
  const failingEntries = feed ? feed.filter((f) => f.hasFailure) : null;
  const failing = failingEntries ? failingEntries.length : null;
  const escalated = failingEntries ? failingEntries.filter((f) => f.verdict === "ESCALATE_TO_HUMAN").length : null;
  const autoFixable = failingEntries ? failingEntries.length - escalated : null;
  const anyConnected = githubStatus?.connected || gitlabStatus?.connected;
  const connectionCount = (githubStatus?.connected ? 1 : 0) + (gitlabStatus?.connected ? 1 : 0);
  const maxFiles = failingEntries ? Math.max(1, ...failingEntries.map((f) => f.files.length)) : 1;

  return (
    <section>
      <div className="tool-section-head">
        <h1>Overview</h1>
        <p className="section-sub">
          GuardRail-CI talks to GitHub and GitLab over their real APIs using a personal access token
          you connect below — not a demo. Every failing pipeline lands in one feed, whichever
          provider it came from.
        </p>
      </div>

      <div className="stat-grid">
        <div className="stat-tile">
          <span className="stat-avatar blue">
            <GithubIcon width="18" height="18" />
          </span>
          <div>
            <strong>{connectionCount}</strong>
            <span>Connections</span>
          </div>
        </div>
        <div className="stat-tile">
          <span className="stat-avatar amber">
            <FolderIcon width="18" height="18" />
          </span>
          <div>
            <strong>{failing === null ? "—" : failing}</strong>
            <span>Repos with failing runs</span>
          </div>
        </div>
        <div className="stat-tile">
          <span className="stat-avatar green">
            <CheckCircleIcon width="18" height="18" />
          </span>
          <div>
            <strong>{autoFixable === null ? "—" : autoFixable}</strong>
            <span>Auto-fixable (data-plane)</span>
          </div>
        </div>
        <div className="stat-tile">
          <span className="stat-avatar rose">
            <AlertIcon width="18" height="18" />
          </span>
          <div>
            <strong>{escalated === null ? "—" : escalated}</strong>
            <span>Escalated to human</span>
          </div>
        </div>
      </div>

      <div className="overview-grid">
        <div className="overview-card">
          <div className="overview-card-head">
            <h3>Verdict breakdown</h3>
          </div>
          {failingEntries && failingEntries.length > 0 ? (
            <div className="donut-row">
              <DonutChart
                segments={[
                  { value: autoFixable, color: "var(--safe)" },
                  { value: escalated, color: "var(--risky)" },
                ]}
              />
              <div className="donut-legend">
                <span>
                  <i className="legend-dot" style={{ background: "var(--safe)" }} /> Auto-fixable ({autoFixable})
                </span>
                <span>
                  <i className="legend-dot" style={{ background: "var(--risky)" }} /> Escalated ({escalated})
                </span>
              </div>
            </div>
          ) : (
            <p className="tool-empty-note">
              {failingEntries ? "Nothing failing right now." : "Connect a provider to see a breakdown."}
            </p>
          )}
        </div>

        <div className="overview-card">
          <div className="overview-card-head">
            <h3>Failing repos</h3>
          </div>
          {failingEntries && failingEntries.length > 0 ? (
            <div className="bar-list">
              {failingEntries.map((f) => (
                <div className="bar-row" key={`${f.provider}-${f.repo}`}>
                  <span className="bar-label">{f.repo}</span>
                  <div className="bar-track">
                    <div
                      className={`bar-fill ${f.verdict === "ESCALATE_TO_HUMAN" ? "risky" : "safe"}`}
                      style={{ width: `${Math.round((f.files.length / maxFiles) * 100)}%` }}
                    />
                  </div>
                  <span className="bar-value">{f.files.length}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="tool-empty-note">
              {failingEntries ? "Nothing failing right now." : "Connect a provider to see this."}
            </p>
          )}
        </div>
      </div>

      <div className="overview-card">
        <div className="overview-card-head">
          <h3>Recent failures</h3>
        </div>
        {failingEntries && failingEntries.length > 0 ? (
          <div className="overview-table-wrap">
            <table className="overview-table">
              <thead>
                <tr>
                  <th>Repo</th>
                  <th>Provider</th>
                  <th>Failed at</th>
                  <th>Verdict</th>
                  <th>Date</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {failingEntries.map((f) => (
                  <tr key={`${f.provider}-${f.repo}-${f.run.id}`}>
                    <td>{f.repo}</td>
                    <td className="capitalize">{f.provider}</td>
                    <td>{f.failedJob?.stepName || f.failedJob?.name || "—"}</td>
                    <td>
                      <span className={`tag ${f.verdict === "AUTO_MERGE_ELIGIBLE" ? "tag-safe" : "tag-risky"}`}>
                        {f.verdict === "AUTO_MERGE_ELIGIBLE" ? "auto-fixable" : "escalated"}
                      </span>
                    </td>
                    <td>{formatFeedDate(f.run.createdAt)}</td>
                    <td>
                      <a className="run-link" href={f.run.url} target="_blank" rel="noreferrer">
                        View <ArrowRightIcon width="12" height="12" />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="tool-empty-note">
            {failingEntries ? "Nothing failing right now." : "Connect a provider to populate this."}
          </p>
        )}
      </div>

      <div className="overview-actions">
        {!anyConnected ? (
          <button className="btn btn-primary" onClick={() => onNavigate("connect")}>
            Connect a provider <ArrowRightIcon />
          </button>
        ) : (
          <button className="btn btn-primary" onClick={() => onNavigate("scan")}>
            Check pipelines <ArrowRightIcon />
          </button>
        )}
        <button className="btn btn-secondary" onClick={() => onNavigate("activity")}>
          View activity & policy
        </button>
      </div>
    </section>
  );
}

function ProviderConnectCard({ label, Icon, endpoint, placeholder, status, onStatusChange, variant }) {
  const [token, setToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  async function connect() {
    if (!token.trim()) {
      setError("Paste a personal access token first.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${endpoint}/connect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: token.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Couldn't connect with that token.");
      setToken("");
      onStatusChange(data);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  async function disconnect() {
    setLoading(true);
    try {
      await fetch(`${endpoint}/disconnect`, { method: "POST" });
      onStatusChange({ connected: false });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="provider-connect">
      <div className="provider-connect-head">
        <Icon width="18" height="18" />
        <h3>{label}</h3>
      </div>

      {status?.connected ? (
        <div className={`connect-card connected ${variant}`}>
          <span className="stat-icon connect">
            <UserIcon width="16" height="16" />
          </span>
          <div>
            <strong>Connected as @{status.username}</strong>
            <span>Authenticated with your token</span>
          </div>
          <button className="btn btn-secondary btn-sm" onClick={disconnect} disabled={loading}>
            <LogOutIcon width="14" height="14" /> Disconnect
          </button>
        </div>
      ) : (
        <div className="connect-card">
          <label className="tool-field">
            <KeyIcon width="14" height="14" />
            <input
              type={showToken ? "text" : "password"}
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder={placeholder}
              spellCheck={false}
              onKeyDown={(e) => e.key === "Enter" && connect()}
            />
            <button
              type="button"
              className="tool-field-toggle"
              onClick={() => setShowToken((v) => !v)}
              aria-label={showToken ? "Hide token" : "Show token"}
            >
              {showToken ? <EyeOffIcon width="14" height="14" /> : <EyeIcon width="14" height="14" />}
            </button>
          </label>
          {error && <p className="error">{error}</p>}
          <button className="btn btn-primary" onClick={connect} disabled={loading}>
            {loading ? "Verifying…" : "Connect"}
          </button>
        </div>
      )}
    </div>
  );
}

function ConnectSection({ githubStatus, gitlabStatus, onGithubStatusChange, onGitlabStatusChange }) {
  return (
    <section>
      <div className="tool-section-head">
        <h1>Connect</h1>
        <p className="section-sub">
          Bring your own token for whichever CI/CD platform you use — kept in memory only for this
          server session, never written to disk. Connect one or both; the pipeline feed merges
          whatever's connected.
        </p>
      </div>

      <div className="provider-connect-grid">
        <ProviderConnectCard
          label="GitHub"
          Icon={GithubIcon}
          endpoint="/api/github"
          placeholder="Personal access token"
          status={githubStatus}
          onStatusChange={onGithubStatusChange}
          variant="blue"
        />
        <ProviderConnectCard
          label="GitLab"
          Icon={GitlabIcon}
          endpoint="/api/gitlab"
          placeholder="Personal access token"
          status={gitlabStatus}
          onStatusChange={onGitlabStatusChange}
          variant="orange"
        />
      </div>
    </section>
  );
}

function PatchView({ before, after }) {
  const hunks = buildHunks(before, after);
  if (hunks.length === 0) return null;
  return (
    <div className="patch-view">
      {hunks.map((hunk, hi) => (
        <pre className="patch-hunk" key={hi}>
          {hunk.map((line, li) => (
            <div className={`patch-line ${line.type}`} key={li}>
              <span className="patch-marker">{line.type === "add" ? "+" : line.type === "remove" ? "-" : " "}</span>
              {line.text}
            </div>
          ))}
        </pre>
      ))}
    </div>
  );
}

function formatFeedDate(iso) {
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}`;
}

function FixedEntry({ entry }) {
  const providerLabel = entry.provider === "gitlab" ? "GitLab" : "GitHub";
  return (
    <div className="feed-entry fixed">
      <div className="feed-entry-head">
        <span className="feed-date">{formatFeedDate(entry.fixedRun.createdAt)}</span>
        <span className={`feed-provider ${entry.provider}`}>{providerLabel}</span>
        <span className="feed-repo">{entry.repo}</span>
        <a className="run-link" href={entry.fixedRun.url} target="_blank" rel="noreferrer">
          View run <ArrowRightIcon width="12" height="12" />
        </a>
      </div>
      <div className="verdict-card safe">
        <h3>
          <CheckCircleIcon /> Fixed
        </h3>
        <p>
          The previously failing run is passing again.{" "}
          <a href={entry.previousFailureUrl} target="_blank" rel="noreferrer">
            See the earlier failure <ArrowRightIcon width="13" height="13" />
          </a>
        </p>
      </div>
    </div>
  );
}

function FeedEntry({ entry }) {
  const [generating, setGenerating] = useState(false);
  const [fixError, setFixError] = useState(null);
  const [fixes, setFixes] = useState(null);
  const [editingFile, setEditingFile] = useState(null);
  const [draft, setDraft] = useState("");
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState(null);
  const [prResult, setPrResult] = useState(null);
  const [copiedFile, setCopiedFile] = useState(null);

  const isSafe = entry.verdict === "AUTO_MERGE_ELIGIBLE";

  async function generateFix() {
    setGenerating(true);
    setFixError(null);
    try {
      const res = await fetch("/api/pipeline/generate-fix", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: entry.provider,
          repo: entry.repo,
          headSha: entry.run.headSha,
          files: entry.files.map((f) => f.file),
          failedJob: entry.failedJob,
          logExcerpt: entry.logExcerpt,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Couldn't generate a fix.");
      setFixes(data.fixes);
    } catch (e) {
      setFixError(e.message);
    } finally {
      setGenerating(false);
    }
  }

  function startEdit(f) {
    setEditingFile(f.file);
    setDraft(f.after);
  }

  function saveEdit(f) {
    setFixes((prev) => prev.map((x) => (x.file === f.file ? { ...x, after: draft } : x)));
    setEditingFile(null);
  }

  async function copyFix(f) {
    await navigator.clipboard.writeText(f.after);
    setCopiedFile(f.file);
    setTimeout(() => setCopiedFile(null), 2000);
  }

  async function applyFix() {
    setApplying(true);
    setApplyError(null);
    try {
      const res = await fetch("/api/pipeline/apply-fix", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: entry.provider,
          repo: entry.repo,
          baseBranch: entry.defaultBranch,
          headSha: entry.run.headSha,
          runUrl: entry.run.url,
          fixes: fixes.map((f) => ({ file: f.file, content: f.after })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Couldn't open the ${entry.provider === "gitlab" ? "merge" : "pull"} request.`);
      setPrResult(data);
    } catch (e) {
      setApplyError(e.message);
    } finally {
      setApplying(false);
    }
  }

  const requestNoun = entry.provider === "gitlab" ? "MR" : "PR";
  const providerLabel = entry.provider === "gitlab" ? "GitLab" : "GitHub";

  return (
    <div className="feed-entry">
      <div className="feed-entry-head">
        <span className="feed-date">{formatFeedDate(entry.run.createdAt)}</span>
        <span className={`feed-provider ${entry.provider}`}>{providerLabel}</span>
        <span className="feed-repo">{entry.repo}</span>
        <a className="run-link" href={entry.run.url} target="_blank" rel="noreferrer">
          View run <ArrowRightIcon width="12" height="12" />
        </a>
      </div>

      <div className="feed-fail">
        <AlertIcon width="15" height="15" />
        <div>
          <strong>
            {entry.failedJob?.name || "Job"} failed
            {entry.failedJob?.stepName ? ` at "${entry.failedJob.stepName}"` : ""}
          </strong>
          {entry.logExcerpt && <pre className="feed-log">{entry.logExcerpt}</pre>}
        </div>
      </div>

      <div className="file-verdicts">
        {entry.files.map((f, i) => (
          <div className="file-verdict-row" key={f.file + i}>
            <span className="file-path">{f.file}</span>
            <span className={`tag ${f.plane === "data-plane" ? "tag-safe" : "tag-risky"}`}>{f.plane}</span>
          </div>
        ))}
      </div>

      <div className={`risk-note ${isSafe ? "low" : "high"}`}>
        {isSafe
          ? "Low risk — data-plane only. GuardRail-CI can self-heal this: generate a fix and open the PR itself."
          : "High risk — control-plane file involved. GuardRail-CI will suggest a fix, but a human must review and apply it — no auto-PR."}
      </div>

      {!fixes && (
        <button className="btn btn-secondary btn-sm" onClick={generateFix} disabled={generating}>
          {generating ? "Generating…" : isSafe ? "Generate fix" : "Suggest a fix"}
        </button>
      )}
      {fixError && <p className="error">{fixError}</p>}

      {fixes && !prResult && (
        <div className="fix-review">
          {fixes.map((f) => (
            <div className="fix-card" key={f.file}>
              <div className="fix-card-head">
                <span>{f.file}</span>
                {editingFile !== f.file && (
                  <button type="button" className="fix-edit-btn" onClick={() => startEdit(f)}>
                    Edit
                  </button>
                )}
              </div>

              {editingFile === f.file ? (
                <div className="fix-edit-box">
                  <textarea value={draft} onChange={(e) => setDraft(e.target.value)} spellCheck={false} />
                  <div className="fix-edit-actions">
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditingFile(null)}>
                      Cancel
                    </button>
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => saveEdit(f)}>
                      Save edit
                    </button>
                  </div>
                </div>
              ) : (
                <PatchView before={f.before} after={f.after} />
              )}

              {!isSafe && editingFile !== f.file && (
                <button type="button" className="btn btn-secondary btn-sm fix-copy-btn" onClick={() => copyFix(f)}>
                  {copiedFile === f.file ? "Copied" : "Copy suggested code"}
                </button>
              )}
            </div>
          ))}

          {isSafe ? (
            <button className="btn btn-primary" onClick={applyFix} disabled={applying}>
              {applying ? `Opening ${requestNoun}…` : `Open ${requestNoun} with this fix`}
            </button>
          ) : (
            <p className="tool-empty-note">
              This touches a control-plane file — apply it yourself after review. GuardRail-CI won't
              open a {requestNoun} automatically here.
            </p>
          )}
          {applyError && <p className="error">{applyError}</p>}
        </div>
      )}

      {prResult && (
        <div className="verdict-card safe">
          <h3>
            <CheckCircleIcon /> {entry.provider === "gitlab" ? "Merge request" : "Draft PR"} opened
          </h3>
          <p>
            {prResult.filesChanged.length} file{prResult.filesChanged.length === 1 ? "" : "s"} changed.{" "}
            <a href={prResult.prUrl} target="_blank" rel="noreferrer">
              Review it on {providerLabel} <ArrowRightIcon width="13" height="13" />
            </a>
          </p>
        </div>
      )}
    </div>
  );
}

function ScanSection({ connected, feed, loading, error, onRefresh }) {
  if (!connected) {
    return (
      <section>
        <div className="tool-section-head">
          <h1>Pipeline failures</h1>
        </div>
        <p className="section-sub">Connect GitHub or GitLab first to check your repositories.</p>
      </section>
    );
  }

  return (
    <section>
      <div className="tool-section-head">
        <h1>Pipeline failures</h1>
        <p className="section-sub">
          Automatically checks your most recently updated repositories for failing runs — no repo to
          pick, no button per repo. Data-plane failures get a reviewable, editable fix; control-plane
          ones are always escalated.
        </p>
      </div>

      <button className="btn btn-secondary btn-sm" onClick={onRefresh} disabled={loading}>
        {loading ? "Checking…" : "Refresh"}
      </button>

      {error && <p className="error">{error}</p>}

      {feed && feed.length === 0 && (
        <div className="tool-result">
          <div className="verdict-card safe">
            <h3>
              <CheckCircleIcon /> Nothing failing
            </h3>
            <p>Recent runs across your repositories are all passing.</p>
          </div>
        </div>
      )}

      {feed && feed.length > 0 && (
        <div className="pipeline-feed">
          {feed.map((entry) =>
            entry.hasFailure ? (
              <FeedEntry entry={entry} key={`${entry.provider}-${entry.repo}-${entry.run.id}`} />
            ) : (
              <FixedEntry entry={entry} key={`${entry.provider}-${entry.repo}-${entry.fixedRun.id}`} />
            )
          )}
        </div>
      )}
    </section>
  );
}

export default function ToolPage() {
  const [section, setSection] = useState("overview");
  const [githubStatus, setGithubStatus] = useState(null);
  const [gitlabStatus, setGitlabStatus] = useState(null);
  const [feed, setFeed] = useState(null);
  const [feedLoading, setFeedLoading] = useState(false);
  const [feedError, setFeedError] = useState(null);

  useEffect(() => {
    fetch("/api/github/status")
      .then((r) => r.json())
      .then(setGithubStatus)
      .catch(() => setGithubStatus({ connected: false }));
    fetch("/api/gitlab/status")
      .then((r) => r.json())
      .then(setGitlabStatus)
      .catch(() => setGitlabStatus({ connected: false }));
  }, []);

  const anyConnected = githubStatus?.connected || gitlabStatus?.connected;
  const connectedProviders = [
    githubStatus?.connected ? `@${githubStatus.username} (GitHub)` : null,
    gitlabStatus?.connected ? `@${gitlabStatus.username} (GitLab)` : null,
  ].filter(Boolean);

  async function loadFeed(silent) {
    if (!silent) setFeedLoading(true);
    setFeedError(null);
    try {
      const res = await fetch("/api/pipeline/feed");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Couldn't check your repositories.");
      setFeed(data.feed);
    } catch (e) {
      if (!silent) setFeedError(e.message);
    } finally {
      if (!silent) setFeedLoading(false);
    }
  }

  // Polls in the background so a pipeline that fails (or gets fixed) shows
  // up on its own -- no manual "Refresh" needed to notice it.
  useEffect(() => {
    if (!anyConnected) return;
    loadFeed();
    const id = setInterval(() => loadFeed(true), 30000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anyConnected]);

  return (
    <div className="tool-page">
      <aside className="tool-sidebar">
        <Link to="/" className="tool-brand">
          <span className="brand-mark">
            <ShieldIcon />
          </span>
          GuardRail-CI
        </Link>

        <nav className="tool-nav">
          {NAV.map(({ key, label, Icon }) => (
            <button
              key={key}
              className={`tool-nav-item ${section === key ? "active" : ""}`}
              onClick={() => setSection(key)}
            >
              <Icon width="16" height="16" />
              {label}
            </button>
          ))}
        </nav>

        <div className="tool-sidebar-footer">
          {connectedProviders.length > 0 ? (
            <div className="sidebar-user">
              <span className="stat-icon connect">
                <UserIcon width="14" height="14" />
              </span>
              <div>
                <strong>{connectedProviders.join(" · ")}</strong>
                <span>Connected</span>
              </div>
            </div>
          ) : (
            <div className="sidebar-user muted">
              <span className="stat-icon">
                <UserIcon width="14" height="14" />
              </span>
              <div>
                <strong>Not connected</strong>
                <span>No token yet</span>
              </div>
            </div>
          )}
          <Link to="/" className="tool-exit">
            ← Exit tool
          </Link>
        </div>
      </aside>

      <main className="tool-main">
        {section === "overview" && (
          <OverviewSection githubStatus={githubStatus} gitlabStatus={gitlabStatus} feed={feed} onNavigate={setSection} />
        )}
        {section === "connect" && (
          <ConnectSection
            githubStatus={githubStatus}
            gitlabStatus={gitlabStatus}
            onGithubStatusChange={setGithubStatus}
            onGitlabStatusChange={setGitlabStatus}
          />
        )}
        {section === "scan" && (
          <ScanSection connected={anyConnected} feed={feed} loading={feedLoading} error={feedError} onRefresh={loadFeed} />
        )}
        {section === "activity" && <DashboardContent />}
      </main>
    </div>
  );
}
