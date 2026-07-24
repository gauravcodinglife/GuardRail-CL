# GuardRail-CI

A policy boundary for agentic CI/CD: when a pipeline fails, GuardRail-CI
classifies every changed file as **data-plane** (application/test code —
safe to auto-fix) or **control-plane** (workflow YAML, secrets, approval
gates — always needs a human), using a plain, readable `policy.yaml` — not
a learned model. If the whole changeset is data-plane, it can generate a
fix and open the PR/MR itself. If anything is control-plane, it still
generates a suggested fix, but a human has to review and apply it.

This repo has two parts:

1. **`backend/`** — Express API: the classifier, a real GitHub MCP client,
   a GitLab REST client, a local-LLM fix-suggestion client, and (a
   separate, optional path) a full GitHub App/webhook/auto-PR pipeline.
2. **`frontend/`** — React/Vite site: a marketing landing page plus `/tool`,
   an interactive dashboard that actually connects to your GitHub/GitLab
   account and does the work described above.

## What's actually live right now

Everything under **`/tool`** works today with nothing but a personal
access token — no GitHub App registration, no webhook tunnel, no OAuth.

- **Connect** — paste a GitHub and/or GitLab personal access token.
  Verified against the provider's API on connect; kept in memory only for
  the life of the backend process, never written to disk.
- **Check pipeline** — automatically checks your most recently updated
  repos/projects on every connected provider for a failing run (polls
  every 30s in the background, plus a manual **Refresh**). For each
  failure it shows:
  - which job/step failed and a short log excerpt (why it failed, in red)
  - the changed files, classified data-plane vs control-plane
  - **low risk (data-plane)** → a "Generate fix" button that calls a local
    LLM, shows the fix as a small red/green diff (with an **Edit** button
    to hand-tweak it), then **"Open PR/MR with this fix"** — GuardRail-CI
    pushes a branch and opens the PR (GitHub) or MR (GitLab) itself
  - **high risk (control-plane)** → "Suggest a fix" runs the same LLM
    call and shows the same diff, but there's no PR/MR button — only
    "Copy suggested code." A human has to apply it themselves.
  - if a repo that was failing now has a passing run, it shows up as a
    green **"Fixed"** card instead of just silently disappearing.
- **Overview** — a small dashboard over the same data: connection count,
  repos currently failing, auto-fixable vs escalated counts, a donut
  chart of the split, a bar list of failing repos, and a recent-failures
  table.
- **Activity & policy** — the raw event log plus an in-browser
  `policy.yaml` editor (validates YAML before saving; restart the backend
  to pick up the change, since policy is loaded once at startup).

### The LLM behind "Generate fix" / "Suggest a fix"

Wired to a **local TinyLlama model served by Ollama**, not a hosted API —
see `backend/llmClient.js`. To make it work:

```bash
# install Ollama: https://ollama.com
ollama pull tinyllama
ollama serve   # usually already running as a background service
```

`OLLAMA_HOST` / `OLLAMA_MODEL` in `backend/.env` let you point at a
different host or model if TinyLlama runs elsewhere. Without Ollama
reachable, "Generate fix"/"Suggest a fix" fails with a clear error instead
of silently doing nothing.

## The separate, optional path: GitHub App + webhooks + auto-PR

This is older code (`githubApp.js`, `webhookHandler.js`, `fixProposal.js`,
`escalate.js`) for a fully automatic, event-driven pipeline: install a
GitHub App on a repo, and a real CI failure triggers a webhook →
classify → draft PR (data-plane, via `fixProposal.js`, which calls
Anthropic — separate from the TinyLlama path above) or an escalation
Issue (control-plane) — with no one needing to open `/tool` at all. It
also gates the login-only `/dashboard` route. None of this is required
for the `/tool` flow described above; it needs its own setup (see
"Setting up the GitHub App" below) and hasn't been exercised against a
real webhook in this environment.

## Structure

```
guardrail-ci-site/
├── README.md
├── backend/
│   ├── server.js              All routes — see below
│   ├── classify.js            The classifier: policy.yaml matcher + changeset verdict
│   ├── policy/policy.yaml     The declarative rule set every stage reads
│   ├── cli.js                 Standalone classifier CLI (works on any git diff, no server needed)
│   ├── mcpGithubClient.js     Real GitHub MCP client — connect/status/CI-file scan for /tool
│   ├── pipelineCheck.js       GitHub: list repos, find failing runs, generate/apply fixes
│   ├── gitlabClient.js        GitLab: same shape as pipelineCheck.js, plain REST + PRIVATE-TOKEN
│   ├── llmClient.js           TinyLlama-via-Ollama client used by both of the above
│   ├── automationClient.js    Octokit wrapper used by the GitHub App webhook path
│   ├── githubApp.js           GitHub App JWT auth, installation tokens, OAuth, webhook signatures
│   ├── webhookHandler.js      Turns a workflow_run webhook into a classified, stored event
│   ├── fixProposal.js         Webhook path's LLM patch generation + draft PR (uses Anthropic)
│   ├── escalate.js            Webhook path's Issue creation, no code touched
│   ├── eventStore.js          JSON-file event log (see note below)
│   └── data/                  papers.json (site content) + events.json (created on first event)
└── frontend/
    └── src/
        ├── App.jsx             Routes: "/", "/tool", "/login", "/dashboard"
        ├── styles.css          The whole site's styling — burgundy/wine theme, single stylesheet
        ├── components/         Icons, Navbar, Hero, FAQ accordion, papers/architecture sections,
        │                       DonutChart, DashboardContent, etc.
        ├── lib/patchHunks.js   Turns a before/after file pair into small git-diff-style hunks
        └── pages/
            ├── LandingPage.jsx  Marketing site
            ├── ToolPage.jsx     The real dashboard described above
            ├── LoginPage.jsx    "Sign in with GitHub" (App OAuth, webhook path only)
            └── DashboardPage.jsx Same event history + policy editor, gated behind login
```

**Why a JSON file instead of a real database:** `better-sqlite3` needs a
native build step (`node-gyp` + a C++ toolchain), not available in every
environment. `eventStore.js` exposes `addEvent`/`updateEvent`/`listEvents`
— swap the file I/O inside it for Postgres/SQLite/whatever if this ever
needs to run concurrently or at real scale; nothing else needs to change.

## Running it locally

Needs Node.js 18+ (built-in `fetch` is used directly in a few places).
Open two terminals.

**Terminal 1 — backend:**
```bash
cd backend
npm install
npm start
```
Starts the API on `http://localhost:4000`.

**Terminal 2 — frontend:**
```bash
cd frontend
npm install
npm run dev
```
Starts the site on `http://localhost:5173`. Vite proxies `/api/*` and
`/auth/*` to the backend (`frontend/vite.config.js`) — the `/auth` proxy
keeps the login session cookie on the same origin the frontend calls.

Open `http://localhost:5173`, click **Open the tool**.

## Environment variables (`backend/.env`)

Copy `backend/.env.example` to `backend/.env` and fill in what you need.
Nothing is required just to browse the site; the `/tool` dashboard only
needs a token pasted into its own Connect page (not an env var) — the env
vars below are for the optional pieces:

| Variable | Needed for |
|---|---|
| `OLLAMA_HOST`, `OLLAMA_MODEL` | "Generate fix" / "Suggest a fix" on `/tool` (defaults already point at local Ollama + tinyllama) |
| `GITHUB_PERSONAL_ACCESS_TOKEN` | Optional fallback token so `/tool` isn't rate-limited before you connect one yourself |
| `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, `GITHUB_APP_CALLBACK_URL`, `GITHUB_WEBHOOK_SECRET` | The optional GitHub App/webhook path only |
| `ANTHROPIC_API_KEY` | The webhook path's `fixProposal.js` only (not the `/tool` TinyLlama flow) |
| `SESSION_SECRET` | Login session cookie signing (webhook path's `/login`) |
| `FRONTEND_URL` | Where OAuth redirects back to after login |

## Setting up the GitHub App (optional — only for the webhook auto-PR path)

1. Go to **github.com/settings/apps/new**:
   - **GitHub App name**: anything unique
   - **Homepage URL**: `http://localhost:5173`
   - **Callback URL**: `http://localhost:4000/auth/github/callback` — check
     **"Request user authorization (OAuth) during installation"**
   - **Webhook URL**: a public tunnel, e.g. `npx smee-client --url https://smee.io/<channel> --target http://localhost:4000/webhooks/github`
   - **Webhook secret**: make one up, note it for `.env`
   - **Repository permissions**: Actions (read), Contents (read & write),
     Issues (read & write), Pull requests (read & write), Metadata (read)
   - **Subscribe to events**: Workflow run
2. Note the App ID, generate a private key (`.pem`), note the Client ID/secret
3. Install the App on the repo(s) you want it watching
4. Fill in `backend/.env` under the GitHub App section (paste the `.pem`
   contents as one line with `\n` for newlines), restart the backend
5. `/login` → sign in → push a commit that breaks CI on that repo → the
   webhook classifies it and either opens a draft PR (data-plane, needs
   `ANTHROPIC_API_KEY`) or an Issue (control-plane, no LLM call)

## Customizing the policy

Edit `backend/policy/policy.yaml` directly, or use the in-browser editor
under `/tool` → Activity & policy (validates YAML before saving). Restart
the backend afterward — policy is loaded once at startup.

## Production build

```bash
cd frontend
npm run build
```
Outputs a static bundle to `frontend/dist/`. Since the app uses
client-side routing, the static host needs an SPA fallback (serve
`index.html` for unknown paths like `/tool`). The backend needs a real
session store (not `express-session`'s in-memory default) and a public
webhook URL if you deploy the GitHub App path for real.

## Not built yet

- **Jenkins / CircleCI / Azure DevOps / Buildkite** as additional feed
  providers (same shape as the GitHub/GitLab clients — Jenkins is the
  most-requested next one, but needs a real instance to verify against)
- **Slack notifications** on escalation (smallest next step for the
  webhook path — post to a channel instead of only showing up in `/tool`)
- Hand-labeled benchmark + precision/recall/F1 evaluation, and a results
  writeup — genuinely separate work, not started
