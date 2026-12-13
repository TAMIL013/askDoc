import { searchByKeywords, searchByMeaning } from "../repositories/chunks";
import { embedTexts } from "../ingest/embed";
import { mergeWithRRF, rerank, type RankedChunk } from "./rank";
import { buildMessages, NOT_FOUND } from "./prompt";
import { askLLM } from "./llm";

const CANDIDATES_PER_SEARCH = 20;
const CANDIDATES_FOR_RERANK = 10;
const PASSAGES_FOR_LLM = 6;
const MIN_RELEVANCE = Number(process.env.MIN_RELEVANCE) || 0.3;

export interface ChatAnswer {
  answer: string;
  citations: Citation[];
  refused: boolean;
  reason?: "no_documents" | "weak_match" | "not_in_passages" | "no_valid_citations";
}

export class UpstreamError extends Error { }

const refuse = (reason: ChatAnswer["reason"]): ChatAnswer => ({ answer: NOT_FOUND, citations: [], refused: true, reason });

export async function answerQuestion(userId: string, question: string): Promise<ChatAnswer> {
  const [questionVector] = await upstream(() => embedTexts([question], "query"));

  const [byMeaning, byKeywords] = await Promise.all([
    searchByMeaning(userId, questionVector, CANDIDATES_PER_SEARCH),
    searchByKeywords(userId, question, CANDIDATES_PER_SEARCH),
  ]);
  if (!byMeaning.length) return refuse("no_documents");

  const candidates = mergeWithRRF(byMeaning, byKeywords).slice(0, CANDIDATES_FOR_RERANK);

  const reranked = await upstream(() => rerank(question, candidates));
  const best = reranked[0].relevance;
  const passages = reranked.slice(0, PASSAGES_FOR_LLM);
  console.log(
    `[chat] best relevance ${best.toFixed(3)} (min ${MIN_RELEVANCE}); best similarity ${byMeaning[0].score.toFixed(3)}; ` +
      `keyword hits ${byKeywords.length}; passages: ${passages.map((p) => `${p.filename} page ${p.page} (${p.relevance.toFixed(2)})`).join(", ")}`,
  );

  if (best < MIN_RELEVANCE) return refuse("weak_match");

  const raw = await upstream(() => askLLM(buildMessages(question, passages)));
  if (!raw || raw.includes(NOT_FOUND)) return refuse("not_in_passages");

  const { text, citations } = checkCitations(raw, passages);
  if (!citations.length) return refuse("no_valid_citations");
  return { answer: text, citations, refused: false };
}

async function upstream<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (err) {
    throw new UpstreamError(err instanceof Error ? err.message : String(err));
  }
}

export interface Citation {
  number: number;
  documentId: string;
  filename: string;
  page: number;
}

export function checkCitations(answer: string, passages: RankedChunk[]) {
  const used = new Set<number>();
  const text = normalizeCitations(answer)
    .replace(/\[(\d+)\]/g, (match, digits: string) => {
      const n = Number(digits);
      if (n < 1 || n > passages.length) return "";
      used.add(n);
      return match;
    })
    .replace(/ {2,}/g, " ")
    .replace(/ +([.,;:])/g, "$1")
    .trim();

  const citations: Citation[] = [...used]
    .sort((a, b) => a - b)
    .map((n) => {
      const p = passages[n - 1];
      return { number: n, documentId: p.documentId, filename: p.filename, page: p.page };
    });
  return { text, citations };
}

function normalizeCitations(answer: string): string {
  return answer.replace(/【\s*(\d+)(?:†[^】]*)?\s*】/g, "[$1]");
}
