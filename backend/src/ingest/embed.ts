import { estimateTokens } from "./chunk";

const VOYAGE_URL = "https://api.voyageai.com/v1/embeddings";
export const EMBEDDING_MODEL = process.env.EMBEDDING_MODEL || "voyage-4";
export const EMBEDDING_DIMENSIONS = 1024;

const MAX_BATCH_TOKENS = 7000;
const MAX_BATCH_ITEMS = 128;
const MAX_ATTEMPTS = { document: 20, query: 2 };

export async function embedTexts(texts: string[], inputType: "document" | "query"): Promise<number[][]> {
  const vectors: number[][] = [];
  const batches = makeBatches(texts);
  for (const [i, batch] of batches.entries()) {
    vectors.push(...(await embedBatch(batch, inputType)));
    if (batches.length > 1) console.log(`[embed] batch ${i + 1}/${batches.length} done`);
  }
  return vectors;
}

function makeBatches(texts: string[]): string[][] {
  const batches: string[][] = [];
  let current: string[] = [];
  let tokens = 0;
  for (const text of texts) {
    const t = estimateTokens(text);
    if (current.length && (tokens + t > MAX_BATCH_TOKENS || current.length >= MAX_BATCH_ITEMS)) {
      batches.push(current);
      current = [];
      tokens = 0;
    }
    current.push(text);
    tokens += t;
  }
  if (current.length) batches.push(current);
  return batches;
}

async function embedBatch(texts: string[], inputType: "document" | "query"): Promise<number[][]> {
  const apiKey = process.env.VOYAGE_API_KEY;
  if (!apiKey) throw new Error("VOYAGE_API_KEY is not set in .env");

  const maxAttempts = MAX_ATTEMPTS[inputType];
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let res: Response;
    try {
      res = await fetch(VOYAGE_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ input: texts, model: EMBEDDING_MODEL, input_type: inputType }),
        signal: AbortSignal.timeout(60_000),
      });
    } catch {
      if (attempt === maxAttempts) throw new Error("Could not reach the embedding service (Voyage)");
      await sleep(5_000);
      continue;
    }

    if (res.status === 429 || res.status >= 500) {
      if (attempt === maxAttempts) {
        throw new Error(
          res.status === 429
            ? "Voyage AI's free-tier limit (3 requests per minute) was reached too many times. Please try again in a few minutes."
            : `Embedding service busy (HTTP ${res.status}); try again later`,
        );
      }
      const waitSeconds = Math.max(Number(res.headers.get("retry-after")) || 0, 20);
      console.log(`[embed] Voyage returned ${res.status}, waiting ${waitSeconds}s (attempt ${attempt}/${maxAttempts})`);
      await sleep(waitSeconds * 1000);
      continue;
    }
    if (!res.ok) {
      const detail = await res.json().then((b) => b.detail).catch(() => "");
      throw new Error(`Embedding service returned HTTP ${res.status}${detail ? `: ${detail}` : ""}`);
    }

    const body = (await res.json()) as { data: { embedding: number[]; index: number }[] };
    const vectors = body.data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
    if (vectors.length !== texts.length || vectors.some((v) => v.length !== EMBEDDING_DIMENSIONS)) {
      throw new Error(`Embedding service returned an unexpected shape (expected ${texts.length} × ${EMBEDDING_DIMENSIONS})`);
    }
    return vectors;
  }
  throw new Error("unreachable");
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
