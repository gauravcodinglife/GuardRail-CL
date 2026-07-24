// Swappable LLM backend for fix suggestions -- currently wired to a local
// TinyLlama model served by Ollama (https://ollama.com):
//   1. Install Ollama
//   2. `ollama pull tinyllama`
//   3. Leave `ollama serve` running (it's the default background service)
// Point OLLAMA_HOST / OLLAMA_MODEL at a different host or model if
// TinyLlama runs elsewhere. Uses /api/chat so Ollama applies the model's
// own chat template instead of us guessing prompt formatting.
const OLLAMA_HOST = process.env.OLLAMA_HOST || "http://localhost:11434";
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "tinyllama";

class LlmNotConfiguredError extends Error {
  constructor(message) {
    super(message);
    this.code = "LLM_NOT_CONFIGURED";
  }
}

async function complete(prompt) {
  let res;
  try {
    res = await fetch(`${OLLAMA_HOST}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        messages: [{ role: "user", content: prompt }],
        stream: false,
      }),
    });
  } catch {
    throw new LlmNotConfiguredError(
      `Couldn't reach TinyLlama at ${OLLAMA_HOST}. Install Ollama, run "ollama pull ${OLLAMA_MODEL}", and make sure "ollama serve" is running.`
    );
  }

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new LlmNotConfiguredError(`TinyLlama request failed (${res.status}): ${text.slice(0, 200)}`);
  }

  const data = await res.json();
  return (data.message?.content || "").trim();
}

module.exports = { complete, LlmNotConfiguredError };
