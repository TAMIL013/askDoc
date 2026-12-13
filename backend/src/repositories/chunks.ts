import { pool } from "../db";

export interface NewChunk {
  page: number;
  content: string;
  embedding: number[];
}

export async function saveChunksAndMarkReady(
  documentId: string,
  userId: string,
  version: number,
  embeddingModel: string,
  chunks: NewChunk[],
): Promise<boolean> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rowCount } = await client.query(
      "UPDATE documents SET status = 'ready', error = NULL, updated_at = now() WHERE id = $1 AND version = $2",
      [documentId, version],
    );
    if (!rowCount) {
      await client.query("ROLLBACK");
      return false;
    }
    await client.query("DELETE FROM chunks WHERE document_id = $1", [documentId]);

    await client.query(
      `INSERT INTO chunks (document_id, user_id, embedding_model, page_number, content, embedding)
       SELECT $1, $2, $3, page, content, embedding::vector
       FROM unnest($4::int[], $5::text[], $6::text[]) AS t(page, content, embedding)`,
      [
        documentId,
        userId,
        embeddingModel,
        chunks.map((c) => c.page),
        chunks.map((c) => c.content),
        chunks.map((c) => `[${c.embedding.join(",")}]`),
      ],
    );

    await client.query("COMMIT");
    return true;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export interface FoundChunk {
  id: string;
  documentId: string;
  filename: string;
  page: number;
  content: string;
  score: number;
}

const FOUND_COLUMNS = `c.id::text AS id, c.document_id AS "documentId", d.filename,
  c.page_number AS page, c.content`;

export async function searchByMeaning(userId: string, questionVector: number[], limit: number): Promise<FoundChunk[]> {
  const { rows } = await pool.query(
    `SELECT ${FOUND_COLUMNS}, 1 - (c.embedding <=> $2::vector) AS score
     FROM chunks c JOIN documents d ON d.id = c.document_id
     WHERE c.user_id = $1
     ORDER BY c.embedding <=> $2::vector
     LIMIT $3`,
    [userId, `[${questionVector.join(",")}]`, limit],
  );
  return rows;
}

export async function searchByKeywords(userId: string, question: string, limit: number): Promise<FoundChunk[]> {
  const { rows } = await pool.query(
    `WITH q AS (
       SELECT replace(plainto_tsquery('english', replace($2, '-', ' '))::text, '&', '|') AS text
     )
     SELECT ${FOUND_COLUMNS}, ts_rank(c.tsv, q.text::tsquery) AS score
     FROM chunks c JOIN documents d ON d.id = c.document_id, q
     WHERE c.user_id = $1 AND q.text <> '' AND c.tsv @@ q.text::tsquery
     ORDER BY score DESC
     LIMIT $3`,
    [userId, question, limit],
  );
  return rows;
}
