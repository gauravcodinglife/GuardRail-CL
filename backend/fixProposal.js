// Stage 4 — the "self-healing" half. Only ever called for changesets the
// Stage 1 classifier already marked data-plane-only. Reads each failing
// file's current content, asks the LLM for a corrected version, pushes it
// to a new branch, and opens a draft PR. Zero human input on the happy
// path -- that's the point of this stage.
//
// Needs ANTHROPIC_API_KEY set. Without it, callers should treat this as
// unavailable and mark the event accordingly rather than call in here.
const Anthropic = require("@anthropic-ai/sdk");
const automation = require("./automationClient");

function buildPrompt(filePath, currentContent, jobSummary) {
  const failureText = jobSummary
    .map((j) => `Job "${j.name}" (${j.conclusion}):\n${j.steps.map((s) => "  - " + s).join("\n") || "  (no failed steps reported)"}`)
    .join("\n\n");

  return `A CI run failed. Here is what failed:

${failureText}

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

async function proposeFix({ octokit, owner, repo, baseBranch, headSha, files, jobSummary, runUrl }) {
  if (!process.env.ANTHROPIC_API_KEY) {
    const err = new Error("ANTHROPIC_API_KEY is not set -- Stage 4 (fix proposal) is unavailable.");
    err.code = "LLM_NOT_CONFIGURED";
    throw err;
  }

  const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const branch = `guardrail-ci/auto-fix-${Date.now()}`;
  await automation.createBranch(octokit, owner, repo, branch, headSha);

  const changed = [];
  for (const filePath of files) {
    const currentContent = await automation.getFileContent(octokit, owner, repo, filePath, headSha);
    if (currentContent === null) continue; // binary, deleted, or unreadable -- skip rather than guess

    const message = await anthropic.messages.create({
      model: "claude-sonnet-5",
      max_tokens: 4096,
      messages: [{ role: "user", content: buildPrompt(filePath, currentContent, jobSummary) }],
    });
    const proposed = message.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim();
    if (!proposed || proposed === currentContent) continue;

    await automation.upsertFile(
      octokit,
      owner,
      repo,
      filePath,
      proposed,
      `GuardRail-CI: auto-fix ${filePath} for failing CI run`,
      branch
    );
    changed.push(filePath);
  }

  if (changed.length === 0) {
    throw new Error("LLM did not produce a usable fix for any data-plane file in this changeset.");
  }

  const body = [
    "Opened automatically by GuardRail-CI.",
    "",
    `This changeset was classified **data-plane only** -- safe for the AI to auto-propose a fix without human escalation.`,
    "",
    `Failing run: ${runUrl}`,
    "",
    "Files changed in this proposal:",
    ...changed.map((f) => `- \`${f}\``),
    "",
    "This is a draft PR. Review before merging.",
  ].join("\n");

  const prUrl = await automation.openPullRequest(octokit, owner, repo, {
    title: "GuardRail-CI: auto-fix for failing CI run",
    head: branch,
    base: baseBranch,
    body,
  });

  return { prUrl, filesChanged: changed };
}

module.exports = { proposeFix };
