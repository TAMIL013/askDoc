import type { ChatMessage } from "./prompt";

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
export const LLM_MODEL = process.env.LLM_MODEL || "openai/gpt-oss-120b";
const MAX_ATTEMPTS = 3;

export async function askLLM(messages: ChatMessage[]): Promise<string> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new Error("GROQ_API_KEY is not set in .env");

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    let res: Response;
    try {
      res = await fetch(GROQ_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: LLM_MODEL, messages, temperature: 0, max_tokens: 4096 }),
        signal: AbortSignal.timeout(60_000),
      });
    } catch {
      if (attempt === MAX_ATTEMPTS) throw new Error("Could not reach the LLM service (Groq)");
      continue;
    }

    if (res.status === 429 || res.status >= 500) {
      if (attempt === MAX_ATTEMPTS) throw new Error(`LLM service busy (HTTP ${res.status}); try again shortly`);
      const waitSeconds = Math.min(Number(res.headers.get("retry-after")) || 3, 10);
      await new Promise((r) => setTimeout(r, waitSeconds * 1000));
      continue;
    }
    if (!res.ok) {
      const detail = await res.json().then((b) => b.error?.message).catch(() => "");
      throw new Error(`LLM service returned HTTP ${res.status}${detail ? `: ${detail}` : ""}`);
    }

    const body = (await res.json()) as { choices: { message: { content: string | null } }[] };
    return body.choices[0]?.message.content?.trim() ?? "";
  }
  throw new Error("unreachable");
}
