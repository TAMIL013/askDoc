import { pool, isUniqueViolation } from "../db";

export async function findDocumentByHash(userId: string, contentHash: string) {
  const { rows } = await pool.query<{ id: string; filename: string }>(
    "SELECT id, filename FROM documents WHERE user_id = $1 AND content_hash = $2",
    [userId, contentHash],
  );
  return rows[0] ?? null;
}

export async function findDocumentByName(userId: string, filename: string) {
  const { rows } = await pool.query<{ id: string; filename: string }>(
    "SELECT id, filename FROM documents WHERE user_id = $1 AND filename = $2",
    [userId, filename],
  );
  return rows[0] ?? null;
}

export async function nextFreeFilename(userId: string, filename: string): Promise<string> {
  const dot = filename.lastIndexOf(".");
  const stem = dot > 0 ? filename.slice(0, dot) : filename;
  const ext = dot > 0 ? filename.slice(dot) : "";
  for (let n = 2; ; n++) {
    const candidate = `${stem} (${n})${ext}`;
    if (!(await findDocumentByName(userId, candidate))) return candidate;
  }
}

export async function createDocument(
  userId: string,
  filename: string,
  contentHash: string,
): Promise<string | null> {
  try {
    const { rows } = await pool.query<{ id: string }>(
      "INSERT INTO documents (user_id, filename, content_hash) VALUES ($1, $2, $3) RETURNING id",
      [userId, filename, contentHash],
    );
    return rows[0].id;
  } catch (err) {
    if (isUniqueViolation(err)) return null;
    throw err;
  }
}

export async function markDocumentFailed(documentId: string, version: number, error: string): Promise<void> {
  try {
    await pool.query(
      "UPDATE documents SET status = 'failed', error = $3, updated_at = now() WHERE id = $1 AND version = $2",
      [documentId, version, error],
    );
  } catch (err) {
    console.error(`[db] could not mark ${documentId} as failed:`, err);
  }
}

export async function failInterruptedDocuments(): Promise<number> {
  const { rowCount } = await pool.query(
    "UPDATE documents SET status = 'failed', " +
      "error = 'Processing was interrupted. Please delete and re-upload.', updated_at = now() " +
      "WHERE status = 'processing'",
  );
  return rowCount ?? 0;
}

export async function listDocuments(userId: string) {
  const { rows } = await pool.query<{ id: string; filename: string; status: string; error: string | null }>(
    "SELECT id, filename, status, error FROM documents WHERE user_id = $1 ORDER BY created_at DESC",
    [userId],
  );
  return rows;
}

export async function findDocumentById(userId: string, documentId: string) {
  const { rows } = await pool.query<{ id: string; filename: string; content_hash: string }>(
    "SELECT id, filename, content_hash FROM documents WHERE id = $1 AND user_id = $2",
    [documentId, userId],
  );
  return rows[0] ?? null;
}

export async function deleteDocument(userId: string, documentId: string): Promise<boolean> {
  const { rowCount } = await pool.query("DELETE FROM documents WHERE id = $1 AND user_id = $2", [
    documentId,
    userId,
  ]);
  return (rowCount ?? 0) > 0;
}

export async function startNewVersion(
  userId: string,
  documentId: string,
  filename: string,
  contentHash: string,
): Promise<number | null> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query<{ version: number }>(
      `UPDATE documents
       SET filename = $3, content_hash = $4, version = version + 1, status = 'processing', error = NULL, updated_at = now()
       WHERE id = $1 AND user_id = $2
       RETURNING version`,
      [documentId, userId, filename, contentHash],
    );
    await client.query("DELETE FROM chunks WHERE document_id = $1", [documentId]);
    await client.query("COMMIT");
    return rows[0]?.version ?? null;
  } catch (err) {
    await client.query("ROLLBACK");
    if (isUniqueViolation(err)) return null;
    throw err;
  } finally {
    client.release();
  }
}
