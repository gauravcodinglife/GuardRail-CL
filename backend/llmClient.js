// Swappable LLM backend for fix suggestions. Defaults to a local model
// served by Ollama (https://ollama.com) -- free, private, no API key:
//   1. Install Ollama
//   2. `ollama pull qwen2.5-coder:1.5b` (or `ollama pull tinyllama` for the
//      smaller/faster/lower-quality option -- see OLLAMA_MODEL below)
//   3. Leave `ollama serve` running (it's the default background service)
// Point OLLAMA_HOST / OLLAMA_MODEL at a different host or model if it runs
// elsewhere.
//
// A connected user can override this per-server-session with their own key
// for a hosted provider (Anthropic, OpenAI, or Gemini) via setUserKey() --
// see /api/ai/connect in server.js. The key lives in memory only, exactly
// like the GitHub/GitLab tokens (mcpGithubClient.js), and is never written
// to disk. While a user key is set, it's used for every completion instead
// of Ollama; disconnecting (or the server restarting) falls straight back
// to Ollama with no other change needed.
const Anthropic = require("@anthropic-ai/sdk");

const OLLAMA_HOST = process.env.OLLAMA_HOST || "http://localhost:11434";
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "qwen2.5-coder:1.5b";
const OLLAMA_TIMEOUT_MS = Number(process.env.OLLAMA_TIMEOUT_MS) || 60000;

// A local model is small enough to frequently ignore "output only the file
// content" and wrap the answer in a code fence and/or a chatty preamble
// ("Sure, here's the fix:") / sign-off ("Let me know if..."). Left alone,
// that prose gets written straight into the diff as if it were file
// content. SYSTEM_PROMPT + temperature 0 reduce how often that happens;
// cleanResponse() strips it on the way out for the cases that still slip
// through -- applied to every provider's output, not just Ollama's, since
// none of them are guaranteed to follow the instruction perfectly either.
const SYSTEM_PROMPT =
  "You are a code-completion engine, not a chat assistant. You output raw file " +
  "content and nothing else: no greetings, no explanations, no markdown code " +
  "fences, no sign-offs. Your entire response is written directly to disk as a file.";

const PROVIDERS = ["anthropic", "openai", "gemini", "grok"];
const PROVIDER_LABEL = { anthropic: "Anthropic", openai: "OpenAI", gemini: "Gemini", grok: "Grok" };

class LlmNotConfiguredError extends Error {
  constructor(message) {
    super(message);
    this.code = "LLM_NOT_CONFIGURED";
  }
}

// Best-effort strip of chat filler a model tacks on despite instructions
// not to. Order matters: a fenced block is the strongest signal of "this
// is the actual content", so it wins over everything else.
function cleanResponse(raw) {
  let text = raw.trim();

  const fenced = text.match(/```(?:[a-zA-Z0-9_+-]*\n)?([\s\S]*?)```/);
  if (fenced) {
    return fenced[1].trim();
  }

  const lines = text.split("\n");

  const preamblePatterns =
    /^(sure|okay|ok|certainly|of course|here'?s|here is|i can|i'll|i will|note:|this is)\b/i;
  while (lines.length > 1 && preamblePatterns.test(lines[0].trim())) {
    lines.shift();
    while (lines.length && lines[0].trim() === "") lines.shift();
  }

  const signoffPatterns = /^(let me know|hope this helps|i hope|feel free|please note)\b/i;
  while (lines.length > 1 && signoffPatterns.test(lines[lines.length - 1].trim())) {
    lines.pop();
    while (lines.length && lines[lines.length - 1].trim() === "") lines.pop();
  }

  return lines.join("\n").trim();
}

// ---------- Ollama (default, no key needed) ----------

async function completeOllama(prompt) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), OLLAMA_TIMEOUT_MS);

  let res;
  try {
    res = await fetch(`${OLLAMA_HOST}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: prompt },
        ],
        options: { temperature: 0 },
        stream: false,
      }),
    });
  } catch (err) {
    if (err.name === "AbortError") {
      throw new LlmNotConfiguredError(
        `The local model at ${OLLAMA_HOST} didn't respond within ${Math.round(OLLAMA_TIMEOUT_MS / 1000)}s. It may be overloaded or still loading into memory -- try again in a moment.`
      );
    }
    throw new LlmNotConfiguredError(
      `Couldn't reach Ollama at ${OLLAMA_HOST}. Install Ollama, run "ollama pull ${OLLAMA_MODEL}", and make sure "ollama serve" is running -- or connect your own AI key instead (see Connect).`
    );
  } finally {
    clearTimeout(timeout);
  }

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new LlmNotConfiguredError(`Local model request failed (${res.status}): ${text.slice(0, 200)}`);
  }

  const data = await res.json();
  return data.message?.content || "";
}

// ---------- Hosted providers (used once a user connects their own key) ----------

async function completeAnthropic(apiKey, prompt) {
  const anthropic = new Anthropic({ apiKey });
  const message = await anthropic.messages.create({
    model: "claude-haiku-4-5",
    max_tokens: 4096,
    system: SYSTEM_PROMPT,
    messages: [{ role: "user", content: prompt }],
  });
  return message.content.map((b) => (b.type === "text" ? b.text : "")).join("");
}

async function completeOpenAI(apiKey, prompt) {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      temperature: 0,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: prompt },
      ],
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`OpenAI request failed (${res.status}): ${text.slice(0, 200)}`);
  }
  const data = await res.json();
  return data.choices?.[0]?.message?.content || "";
}

async function completeGemini(apiKey, prompt) {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0 },
      }),
    }
  );
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Gemini request failed (${res.status}): ${text.slice(0, 200)}`);
  }
  const data = await res.json();
  const parts = data.candidates?.[0]?.content?.parts || [];
  return parts.map((p) => p.text || "").join("");
}

// xAI's Grok API is wire-compatible with OpenAI's chat completions shape --
// same request/response, just a different base URL and model name.
async function completeGrok(apiKey, prompt) {
  const res = await fetch("https://api.x.ai/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: "grok-2-latest",
      temperature: 0,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: prompt },
      ],
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Grok request failed (${res.status}): ${text.slice(0, 200)}`);
  }
  const data = await res.json();
  return data.choices?.[0]?.message?.content || "";
}

const HOSTED_COMPLETERS = { anthropic: completeAnthropic, openai: completeOpenAI, gemini: completeGemini, grok: completeGrok };

// ---------- User key state (in memory only, per server process) ----------

let userProvider = null;
let userApiKey = null;

async function setUserKey(provider, apiKey) {
  if (!PROVIDERS.includes(provider)) {
    throw new Error(`Unknown provider "${provider}" -- choose one of: ${PROVIDERS.join(", ")}.`);
  }
  const key = (apiKey || "").trim();
  if (!key) throw new Error("Paste an API key first.");

  // Verify with a trivial call before accepting it, same as the GitHub/
  // GitLab connect flow -- a bad key should fail here, not on the first
  // real fix generation.
  try {
    await HOSTED_COMPLETERS[provider](key, "Reply with the single word OK.");
  } catch (err) {
    throw new Error(`${PROVIDER_LABEL[provider]} rejected that key: ${err.message}`);
  }

  userProvider = provider;
  userApiKey = key;
  return { connected: true, provider };
}

function clearUserKey() {
  userProvider = null;
  userApiKey = null;
}

function getUserKeyStatus() {
  return { connected: Boolean(userProvider), provider: userProvider };
}

async function complete(prompt) {
  const raw = userProvider ? await HOSTED_COMPLETERS[userProvider](userApiKey, prompt) : await completeOllama(prompt);
  return cleanResponse(raw || "");
}

module.exports = { complete, setUserKey, clearUserKey, getUserKeyStatus, LlmNotConfiguredError };
