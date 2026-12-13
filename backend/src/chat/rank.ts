import type { FoundChunk } from "../repositories/chunks";

const K = 60;

export interface RankedChunk extends FoundChunk {
  rrf: number;
  similarity: number | null;
}

export function mergeWithRRF(byMeaning: FoundChunk[], byKeywords: FoundChunk[]): RankedChunk[] {
  const merged = new Map<string, RankedChunk>();
  const add = (list: FoundChunk[], fromMeaning: boolean) => {
    list.forEach((chunk, index) => {
      const points = 1 / (K + index + 1);
      const existing = merged.get(chunk.id);
      if (existing) existing.rrf += points;
      else merged.set(chunk.id, { ...chunk, rrf: points, similarity: null });
      if (fromMeaning) merged.get(chunk.id)!.similarity = chunk.score;
    });
  };
  add(byMeaning, true);
  add(byKeywords, false);
  return [...merged.values()].sort((a, b) => b.rrf - a.rrf);
}

const VOYAGE_RERANK_URL = "https://api.voyageai.com/v1/rerank";
export const RERANK_MODEL = process.env.RERANK_MODEL || "rerank-2.5";
const MAX_ATTEMPTS = 2;

export interface RerankedChunk extends RankedChunk {
  relevance: number;
}

export async function rerank(question: string, candidates: RankedChunk[]): Promise<RerankedChunk[]> {
  const apiKey = process.env.VOYAGE_API_KEY;
  if (!apiKey) throw new Error("VOYAGE_API_KEY is not set in .env");

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    let res: Response;
    try {
      res = await fetch(VOYAGE_RERANK_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ query: question, documents: candidates.map((c) => c.content), model: RERANK_MODEL }),
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      if (attempt === MAX_ATTEMPTS) throw new Error("Could not reach the reranking service (Voyage)");
      continue;
    }

    if (res.status === 429 || res.status >= 500) {
      if (attempt === MAX_ATTEMPTS) throw new Error(`Reranking service busy (HTTP ${res.status}); try again shortly`);
      const waitSeconds = Math.min(Number(res.headers.get("retry-after")) || 20, 20);
      console.log(`[rerank] Voyage returned ${res.status}, waiting ${waitSeconds}s`);
      await new Promise((r) => setTimeout(r, waitSeconds * 1000));
      continue;
    }
    if (!res.ok) {
      const detail = await res.json().then((b) => b.detail).catch(() => "");
      throw new Error(`Reranking service returned HTTP ${res.status}${detail ? `: ${detail}` : ""}`);
    }

    const body = (await res.json()) as { data: { index: number; relevance_score: number }[] };
    if (body.data.length !== candidates.length) {
      throw new Error(`Reranking service returned ${body.data.length} scores for ${candidates.length} passages`);
    }
    return body.data
      .map((d) => ({ ...candidates[d.index], relevance: d.relevance_score }))
      .sort((a, b) => b.relevance - a.relevance);
  }
  throw new Error("unreachable");
}
