// Real CI-run failure detection + LLM-proposed fix for the simple
// personal-token flow (mcpGithubClient.js's connection) -- no GitHub App
// installation required. Reuses automationClient's octokit-based helpers,
// just authenticated with the already-verified personal token instead of
// an installation token.
const { Octokit } = require("@octokit/rest");
const llm = require("./llmClient");
const automation = require("./automationClient");
const { classifyChangeset } = require("./classify");

function octokitForToken(token) {
  return new Octokit({ auth: token });
}

async function listRepos(token) {
  const octokit = octokitForToken(token);
  const { data } = await octokit.repos.listForAuthenticatedUser({
    sort: "updated",
    per_page: 60,
  });
  return data.map((r) => ({
    fullName: r.full_name,
    private: r.private,
    defaultBranch: r.default_branch,
  }));
}

// Looks at the two most recent runs overall (not just failed ones) so a
// fix that actually worked shows up as "fixed" instead of the feed just
// silently repeating the same stale failure forever.
async function getRecentRuns(octokit, owner, repo) {
  const { data } = await octokit.actions.listWorkflowRunsForRepo({ owner, repo, per_page: 2 });
  return data.workflow_runs;
}

async function getFailedJob(octokit, owner, repo, runId) {
  const { data } = await octokit.actions.listJobsForWorkflowRun({ owner, repo, run_id: runId });
  const job = data.jobs.find((j) => j.conclusion === "failure") || data.jobs[0] || null;
  if (!job) return null;
  const step = (job.steps || []).find((s) => s.conclusion === "failure");
  return { id: job.id, name: job.name, stepName: step ? step.name : null };
}

// GitHub's log-download endpoint 302s to a plain-text blob; Octokit follows
// the redirect and hands back the raw text. Trimmed to the tail -- that's
// where the actual failure output lives, the rest is setup noise.
async function getLogExcerpt(octokit, owner, repo, jobId) {
  try {
    const { data } = await octokit.actions.downloadJobLogsForWorkflowRun({
      owner,
      repo,
      job_id: jobId,
    });
    const text = typeof data === "string" ? data : String(data);
    const lines = text.split("\n").filter((l) => l.trim().length > 0);
    // Kept short on purpose -- this is meant to read like "why it failed" at
    // a glance, not a full log dump.
    return lines.slice(-8).join("\n");
  } catch {
    return null;
  }
}

// Checks the most recently updated repos for a failed run, instead of
// making the human pick one repo first -- surfaces whatever is actually
// broken across the account as a feed, sorted newest-first.
async function checkAllRepos(token, limit = 8) {
  const repos = await listRepos(token);
  const targets = repos.slice(0, limit);

  const results = await Promise.all(
    targets.map(async (r) => {
      const [owner, name] = r.fullName.split("/");
      try {
        const result = await checkPipeline(token, owner, name);
        if (result.hasFailure || result.recentlyFixed) return { repo: r.fullName, ...result };
        return null;
      } catch {
        return null; // one repo failing to check (no Actions access, etc.) shouldn't sink the feed
      }
    })
  );

  return results
    .filter(Boolean)
    .sort((a, b) => {
      const aDate = a.hasFailure ? a.run.createdAt : a.fixedRun.createdAt;
      const bDate = b.hasFailure ? b.run.createdAt : b.fixedRun.createdAt;
      return new Date(bDate) - new Date(aDate);
    });
}

async function checkPipeline(token, owner, repo) {
  const octokit = octokitForToken(token);

  const [runs, repoInfo] = await Promise.all([
    getRecentRuns(octokit, owner, repo),
    octokit.repos.get({ owner, repo }).then((r) => r.data),
  ]);

  const latest = runs[0] || null;
  const previous = runs[1] || null;

  if (!latest) {
    return { hasFailure: false, defaultBranch: repoInfo.default_branch };
  }

  if (latest.conclusion !== "failure") {
    // Latest run passed -- if the one before it had failed, this is a fix
    // landing, not just "nothing to report".
    if (previous && previous.conclusion === "failure") {
      return {
        hasFailure: false,
        recentlyFixed: true,
        defaultBranch: repoInfo.default_branch,
        fixedRun: { id: latest.id, url: latest.html_url, createdAt: latest.created_at, headBranch: latest.head_branch },
        previousFailureUrl: previous.html_url,
      };
    }
    return { hasFailure: false, defaultBranch: repoInfo.default_branch };
  }

  const run = latest;
  const failedJob = await getFailedJob(octokit, owner, repo, run.id);
  const logExcerpt = failedJob ? await getLogExcerpt(octokit, owner, repo, failedJob.id) : null;
  const files = await automation.getCommitFiles(octokit, owner, repo, run.head_sha);
  const classification = classifyChangeset(files);

  return {
    hasFailure: true,
    defaultBranch: repoInfo.default_branch,
    run: {
      id: run.id,
      url: run.html_url,
      headSha: run.head_sha,
      headBranch: run.head_branch,
      name: run.name,
      createdAt: run.created_at,
    },
    failedJob,
    logExcerpt,
    ...classification, // files, verdict, reasoning
  };
}

function buildFixPrompt(filePath, currentContent, failedJob, logExcerpt) {
  return `A CI run failed. Failing job: "${failedJob?.name || "unknown"}"${
    failedJob?.stepName ? `, step "${failedJob.stepName}"` : ""
  }.

Relevant log output:
---
${logExcerpt || "(no log available)"}
---

Here is the current content of ${filePath}, a data-plane file GuardRail-CI has
already cleared as safe to auto-fix (no workflow config, secrets, or approval
gates -- just application/test code):

---
${currentContent}
---

Return ONLY the full corrected content of this file, with no explanation, no
markdown code fences, and no commentary -- just the raw file content a
patch tool could write straight to disk.`;
}

async function generateFixes(token, owner, repo, { headSha, files, failedJob, logExcerpt }) {
  const octokit = octokitForToken(token);

  const fixes = [];
  for (const filePath of files) {
    const before = await automation.getFileContent(octokit, owner, repo, filePath, headSha);
    if (before === null) continue; // binary, deleted, or unreadable -- skip rather than guess

    const after = await llm.complete(buildFixPrompt(filePath, before, failedJob, logExcerpt));
    if (!after || after === before) continue;

    fixes.push({ file: filePath, before, after });
  }
  return fixes;
}

async function applyFixes(token, owner, repo, { baseBranch, headSha, runUrl, fixes }) {
  const octokit = octokitForToken(token);
  const branch = `guardrail-ci/auto-fix-${Date.now()}`;
  await automation.createBranch(octokit, owner, repo, branch, headSha);

  const changed = [];
  for (const { file, after } of fixes) {
    await automation.upsertFile(
      octokit,
      owner,
      repo,
      file,
      after,
      `GuardRail-CI: auto-fix ${file} for failing CI run`,
      branch
    );
    changed.push(file);
  }

  if (changed.length === 0) {
    throw new Error("No files were written -- nothing to open a PR for.");
  }

  const body = [
    "Opened automatically by GuardRail-CI.",
    "",
    "This changeset was classified **data-plane only** -- safe for the AI to auto-propose a fix without human escalation.",
    "",
    runUrl ? `Failing run: ${runUrl}` : null,
    "",
    "Files changed in this proposal:",
    ...changed.map((f) => `- \`${f}\``),
    "",
    "This is a draft PR. Review before merging.",
  ]
    .filter((l) => l !== null)
    .join("\n");

  const prUrl = await automation.openPullRequest(octokit, owner, repo, {
    title: "GuardRail-CI: auto-fix for failing CI run",
    head: branch,
    base: baseBranch,
    body,
  });

  return { prUrl, filesChanged: changed };
}

module.exports = { listRepos, checkAllRepos, checkPipeline, generateFixes, applyFixes };
