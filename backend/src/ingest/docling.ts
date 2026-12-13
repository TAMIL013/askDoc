const DOCLING_URL = process.env.DOCLING_URL ?? "http://localhost:5001";

export interface DoclingRef {
  $ref: string;
}
interface Prov {
  page_no: number;
}
export interface DoclingText {
  label: string;
  text: string;
  prov: Prov[];
  children: DoclingRef[];
}
export interface DoclingTableCell {
  text: string;
  column_header: boolean;
}
export interface DoclingTable {
  prov: Prov[];
  children: DoclingRef[];
  data: { num_rows: number; num_cols: number; grid: DoclingTableCell[][] };
}
export interface DoclingNode {
  label: string;
  prov?: Prov[];
  children: DoclingRef[];
}
export interface DoclingDocument {
  body: { children: DoclingRef[] };
  pages: Record<string, unknown>;
  texts: DoclingText[];
  tables: DoclingTable[];
  pictures: DoclingNode[];
  groups: DoclingNode[];
}

export async function parseWithDocling(pdf: Buffer, filename: string): Promise<DoclingDocument> {
  const form = new FormData();
  form.append("files", new Blob([new Uint8Array(pdf)], { type: "application/pdf" }), filename);
  form.append("to_formats", "json");
  form.append("do_ocr", "false");

  let res: Response;
  try {
    res = await fetch(`${DOCLING_URL}/v1/convert/file`, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(10 * 60 * 1000),
    });
  } catch {
    throw new Error("Could not reach the PDF parser (Docling) or it took too long");
  }
  if (!res.ok) {
    throw new Error(`Docling returned HTTP ${res.status}`);
  }

  const body = await res.json();
  if (body.status !== "success" || !body.document?.json_content) {
    throw new Error(`Docling could not convert the file (status: ${body.status})`);
  }
  return body.document.json_content as DoclingDocument;
}
