import type { DoclingDocument, DoclingRef, DoclingTable } from "./docling";

export interface Block {
  page: number;
  kind: "heading" | "text" | "table";
  text: string;
}

const SKIP_LABELS = new Set(["page_header", "page_footer"]);

export function buildBlocks(doc: DoclingDocument): Block[] {
  const blocks: Block[] = [];

  function visit(ref: DoclingRef) {
    const [, kind, index] = ref.$ref.split("/");
    const i = Number(index);

    if (kind === "texts") {
      const item = doc.texts[i];
      const page = item.prov[0]?.page_no;
      const text = item.text.trim();
      if (!SKIP_LABELS.has(item.label) && page && text) {
        if (item.label === "section_header") blocks.push({ page, kind: "heading", text });
        else if (item.label === "list_item") blocks.push({ page, kind: "text", text: `- ${text}` });
        else blocks.push({ page, kind: "text", text });
      }
      item.children.forEach(visit);
    } else if (kind === "tables") {
      const table = doc.tables[i];
      const page = table.prov[0]?.page_no;
      const markdown = tableToMarkdown(table);
      if (page && markdown) blocks.push({ page, kind: "table", text: markdown });
    } else if (kind === "pictures") {
      for (const child of doc.pictures[i].children) {
        const [, childKind, childIndex] = child.$ref.split("/");
        if (childKind === "texts" && doc.texts[Number(childIndex)].label === "caption") visit(child);
      }
    } else if (kind === "groups") {
      doc.groups[i].children.forEach(visit);
    }
  }

  doc.body.children.forEach(visit);
  return blocks;
}

export function tableToMarkdown(table: DoclingTable): string {
  const grid = table.data.grid;
  if (!grid.length) return "";

  const clean = (s: string) => (s ?? "").replace(/\s+/g, " ").replace(/\|/g, "/").trim();

  let headerRows = 0;
  while (headerRows < grid.length - 1 && grid[headerRows].some((c) => c.column_header)) headerRows++;
  if (headerRows === 0) headerRows = 1;

  const columns = grid[0].map((_, col) => {
    const parts: string[] = [];
    for (let r = 0; r < headerRows; r++) {
      const text = clean(grid[r][col]?.text);
      if (text && parts[parts.length - 1] !== text) parts.push(text);
    }
    return parts.join(" – ");
  });

  const lines = [
    `| ${columns.join(" | ")} |`,
    `| ${columns.map(() => "---").join(" | ")} |`,
    ...grid.slice(headerRows).map((row) => `| ${row.map((c) => clean(c.text)).join(" | ")} |`),
  ];
  return lines.join("\n");
}
