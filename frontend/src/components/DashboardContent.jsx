import { useEffect, useState } from "react";
import { CheckCircleIcon, AlertIcon, BookIcon, TerminalIcon } from "./Icons.jsx";

const PLACEHOLDER_EVENTS = [
  {
    id: "example-1",
    repo: "acme/payments-api",
    verdict: "AUTO_MERGE_ELIGIBLE",
    status: "fix_proposed",
    files: [{ file: "src/handlers/checkout.py", plane: "data-plane" }],
    prUrl: "#",
    createdAt: new Date(Date.now() - 3 * 3600_000).toISOString(),
  },
  {
    id: "example-2",
    repo: "acme/payments-api",
    verdict: "ESCALATE_TO_HUMAN",
    status: "escalated",
    files: [{ file: ".github/workflows/deploy.yml", plane: "control-plane" }],
    issueUrl: "#",
    createdAt: new Date(Date.now() - 26 * 3600_000).toISOString(),
  },
  {
    id: "example-3",
    repo: "acme/internal-tools",
    verdict: "AUTO_MERGE_ELIGIBLE",
    status: "classified",
    files: [{ file: "tests/test_export.py", plane: "data-plane" }],
    createdAt: new Date(Date.now() - 50 * 3600_000).toISOString(),
  },
];

const STATUS_LABEL = {
  classified: "Classified",
  fix_proposed: "Fix proposed",
  fix_skipped_no_llm_key: "Fix skipped (no LLM key)",
  fix_failed: "Fix failed",
  escalated: "Escalated",
  escalate_failed: "Escalation failed",
};

function StatusBadge({ status }) {
  const safe = status === "fix_proposed" || status === "classified";
  return <span className={`tag ${safe ? "tag-safe" : "tag-risky"}`}>{STATUS_LABEL[status] || status}</span>;
}

// Stage 6's dashboard content, factored out so it can render both behind
// the full GitHub App OAuth login (DashboardPage, for later) and behind
// the simpler personal-token connection already used on /tool (now).
export default function DashboardContent() {
  const [events, setEvents] = useState(null);
  const [policyText, setPolicyText] = useState("");
  const [policyStatus, setPolicyStatus] = useState(null);
  const [policyError, setPolicyError] = useState(null);
  const [loadError, setLoadError] = useState(null);

  useEffect(() => {
    Promise.all([
      fetch("/api/events").then((r) => (r.ok ? r.json() : Promise.reject(new Error("events")))),
      fetch("/api/policy/raw").then((r) => (r.ok ? r.text() : Promise.reject(new Error("policy")))),
    ])
      .then(([evts, policy]) => {
        setEvents(evts);
        setPolicyText(policy);
      })
      .catch(() => setLoadError("Couldn't load dashboard data. Make sure you're connected to GitHub above."));
  }, []);

  async function savePolicy() {
    setPolicyStatus("saving");
    setPolicyError(null);
    try {
      const res = await fetch("/api/policy/raw", {
        method: "PUT",
        headers: { "Content-Type": "text/plain" },
        body: policyText,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Couldn't save policy.yaml.");
      setPolicyStatus("saved");
    } catch (e) {
      setPolicyError(e.message);
      setPolicyStatus(null);
    }
  }

  if (loadError) return <p className="error">{loadError}</p>;
  if (events === null) return null;

  const usingPlaceholders = events.length === 0;
  const rows = usingPlaceholders ? PLACEHOLDER_EVENTS : events;

  return (
    <>
      <section className="dashboard-section">
        <div className="tool-scanner-head">
          <TerminalIcon width="16" height="16" />
          <span>events</span>
        </div>
        <h1>CI failures, classified</h1>
        <p className="section-sub">
          Every real CI failure on a connected repo lands here the moment the GitHub App's webhook
          (Stage 2/3) is set up, tagged with GuardRail-CI's verdict and what happened next.
        </p>

        {usingPlaceholders && (
          <div className="callout dashboard-placeholder-note">
            <p>
              No live events yet — that needs the GitHub App + webhook set up (see README), which
              hasn't been done yet. The rows below are illustrative example data so you can see the
              shape of the dashboard in the meantime.
            </p>
          </div>
        )}

        <div className="events-table">
          {rows.map((e) => (
            <div className="event-row" key={e.id}>
              <div className="event-row-main">
                <span className="file-path">{e.repo}</span>
                <span className={`tag ${e.verdict === "AUTO_MERGE_ELIGIBLE" ? "tag-safe" : "tag-risky"}`}>
                  {e.verdict === "AUTO_MERGE_ELIGIBLE" ? <CheckCircleIcon width="13" height="13" /> : <AlertIcon width="13" height="13" />}
                  {e.verdict === "AUTO_MERGE_ELIGIBLE" ? "Data-plane" : "Control-plane"}
                </span>
                <StatusBadge status={e.status} />
              </div>
              <div className="event-row-files">
                {(e.files || []).map((f, i) => (
                  <span className="matched-rule" key={i}>
                    {f.file}
                  </span>
                ))}
              </div>
              <div className="event-row-links">
                {e.prUrl && (
                  <a href={e.prUrl} target="_blank" rel="noreferrer">
                    View PR
                  </a>
                )}
                {e.issueUrl && (
                  <a href={e.issueUrl} target="_blank" rel="noreferrer">
                    View Issue
                  </a>
                )}
                <span className="event-row-time">{new Date(e.createdAt).toLocaleString()}</span>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="dashboard-section">
        <div className="tool-scanner-head">
          <BookIcon width="16" height="16" />
          <span>policy.yaml</span>
        </div>
        <h1>Edit the policy</h1>
        <p className="section-sub">
          Every classification above (and every scan on this page) reads this file. Edit it here —
          the backend validates the YAML before saving, but needs a restart to pick up the change.
        </p>

        <textarea
          className="file-input policy-editor"
          value={policyText}
          onChange={(e) => setPolicyText(e.target.value)}
          spellCheck={false}
          rows={18}
        />
        <div className="policy-actions">
          <button className="btn btn-primary" onClick={savePolicy} disabled={policyStatus === "saving"}>
            {policyStatus === "saving" ? "Saving…" : "Save policy.yaml"}
          </button>
          {policyStatus === "saved" && <span className="policy-saved-note">Saved — restart the backend to apply it.</span>}
          {policyError && <p className="error">{policyError}</p>}
        </div>
      </section>
    </>
  );
}
