export type DocumentStatus = "processing" | "ready" | "failed";

export interface DocumentItem {
  id: string;
  filename: string;
  status: DocumentStatus;
  error?: string | null;
}

export interface Citation {
  number: number;
  documentId: string;
  filename: string;
  page: number;
}

export interface ChatAnswer {
  answer: string;
  citations: Citation[];
  refused: boolean;
  reason?: string;
}

export interface User {
  email: string;
  name: string;
  picture?: string;
}

export type Message =
  | { id: string; role: "user"; text: string }
  | { id: string; role: "assistant"; text: string; citations: Citation[]; refused: boolean }
  | { id: string; role: "notice"; text: string; tone: "info" | "success" | "error" };
