import type { Block } from "./blocks";

export interface Chunk {
  page: number;
  content: string;
}

const MAX_TOKENS = 700;
const OVERLAP_TOKENS = 80;
const PIECE_TOKENS = MAX_TOKENS - 60;

export const estimateTokens = (text: string) => Math.ceil(text.length / 4);

interface Unit {
  kind: Block["kind"];
  text: string;
  heading: string;
  overlap?: boolean;
}

export function chunkBlocks(blocks: Block[]): Chunk[] {
  const chunks: Chunk[] = [];
  let heading = "";

  for (const page of groupByPage(blocks)) {
    const units: Unit[] = [];
    for (const block of page.blocks) {
      if (block.kind === "heading") heading = block.text;
      const pieces =
        block.kind === "table" ? splitTable(block.text) : block.kind === "text" ? splitText(block.text) : [block.text];
      for (const text of pieces) units.push({ kind: block.kind, text, heading });
    }

    let current: Unit[] = [];
    const emit = () => {
      if (current.some((u) => u.kind !== "heading")) chunks.push({ page: page.number, content: render(current) });
      const last = current[current.length - 1];
      current = last && last.kind === "text" ? [{ ...last, text: tail(last.text), overlap: true }] : [];
    };
    for (const unit of units) {
      const size = estimateTokens(render([...current, unit]));
      if (size > MAX_TOKENS && current.length) {
        if (current.every((u) => u.overlap)) current = [];
        else emit();
      }
      current.push(unit);
    }
    if (current.some((u) => u.kind !== "heading")) chunks.push({ page: page.number, content: render(current) });
  }
  return chunks;
}

function render(units: Unit[]): string {
  if (!units.length) return "";
  const first = units[0];
  const prefix = first.kind !== "heading" && first.heading ? `Section: ${first.heading}\n\n` : "";
  return prefix + units.map((u) => u.text).join("\n\n");
}

function groupByPage(blocks: Block[]) {
  const pages: { number: number; blocks: Block[] }[] = [];
  for (const block of blocks) {
    const last = pages[pages.length - 1];
    if (last && last.number === block.page) last.blocks.push(block);
    else pages.push({ number: block.page, blocks: [block] });
  }
  return pages;
}

function splitText(text: string): string[] {
  if (estimateTokens(text) <= PIECE_TOKENS) return [text];
  const maxChars = PIECE_TOKENS * 4;
  const pieces: string[] = [];
  let current = "";
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    if ((current + " " + sentence).length > maxChars && current) {
      pieces.push(current);
      current = "";
    }
    for (let s = sentence; s.length; s = s.slice(maxChars)) {
      const part = s.slice(0, maxChars);
      if (part.length === maxChars) pieces.push(part);
      else current = current ? `${current} ${part}` : part;
    }
  }
  if (current) pieces.push(current);
  return pieces;
}

function splitTable(markdown: string): string[] {
  if (estimateTokens(markdown) <= PIECE_TOKENS) return [markdown];
  const [header, divider, ...rows] = markdown.split("\n");
  const pieces: string[] = [];
  let current: string[] = [];
  for (const row of rows) {
    if (estimateTokens([header, divider, ...current, row].join("\n")) > PIECE_TOKENS && current.length) {
      pieces.push([header, divider, ...current].join("\n"));
      current = [];
    }
    current.push(row);
  }
  if (current.length) pieces.push([header, divider, ...current].join("\n"));
  return pieces;
}

function tail(text: string): string {
  const maxChars = OVERLAP_TOKENS * 4;
  if (text.length <= maxChars) return text;
  const cut = text.slice(-maxChars);
  return "…" + cut.slice(cut.indexOf(" ") + 1);
}
