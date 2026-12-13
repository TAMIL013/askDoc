import { mkdir, writeFile } from "node:fs/promises";
import { markDocumentFailed } from "../repositories/documents";
import { saveChunksAndMarkReady } from "../repositories/chunks";
import { parseWithDocling } from "./docling";
import { buildBlocks } from "./blocks";
import { chunkBlocks } from "./chunk";
import { embedTexts, EMBEDDING_MODEL } from "./embed";

export async function processDocument(documentId: string, userId: string, version: number, filename: string, pdf: Buffer) {
  const started = Date.now();
  const elapsed = () => ((Date.now() - started) / 1000).toFixed(1);
  try {
    const parsed = await parseWithDocling(pdf, filename);
    console.log(
      `[ingest] ${documentId}: parsed in ${elapsed()}s — ` +
        `${Object.keys(parsed.pages).length} pages, ${parsed.texts.length} text items, ` +
        `${parsed.tables.length} tables`,
    );
    if (process.env.SAVE_PARSED_OUTPUT === "true") {
      await mkdir("debug", { recursive: true });
      await writeFile(`debug/${documentId}.json`, JSON.stringify(parsed, null, 2));
    }

    const blocks = buildBlocks(parsed);
    const chunks = chunkBlocks(blocks);
    if (!chunks.length) {
      throw new Error("No readable text found. Is this a scanned PDF? Scanned PDFs aren't supported yet.");
    }
    console.log(`[ingest] ${documentId}: ${blocks.length} blocks → ${chunks.length} chunks`);

    const vectors = await embedTexts(chunks.map((c) => c.content), "document");

    const saved = await saveChunksAndMarkReady(
      documentId,
      userId,
      version,
      EMBEDDING_MODEL,
      chunks.map((c, i) => ({ page: c.page, content: c.content, embedding: vectors[i] })),
    );
    console.log(
      saved
        ? `[ingest] ${documentId}: ready in ${elapsed()}s`
        : `[ingest] ${documentId}: version ${version} was replaced or deleted meanwhile; not saved`,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[ingest] ${documentId}: failed after ${elapsed()}s — ${message}`);
    await markDocumentFailed(documentId, version, message);
  }
}
