import { getIdToken } from "./firebase";
import type { ChatAnswer, DocumentItem } from "./types";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public data: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

let onUnauthorized: () => void = () => {};
export const setUnauthorizedHandler = (handler: () => void) => {
  onUnauthorized = handler;
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    const token = await getIdToken();
    const headers = new Headers(init?.headers);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    res = await fetch(`/api${path}`, { ...init, headers });
  } catch {
    throw new ApiError(0, "NETWORK", "Can't reach the server. Is the backend running?");
  }
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) onUnauthorized();
    throw new ApiError(res.status, body.code ?? "ERROR", body.message ?? "Something went wrong.", body);
  }
  return body as T;
}

function fileForm(file: File, extra: Record<string, string> = {}) {
  const form = new FormData();
  form.append("file", file);
  for (const [key, value] of Object.entries(extra)) form.append(key, value);
  return form;
}

const json = (data: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(data),
});

export const api = {
  listDocuments: () => request<DocumentItem[]>("/documents"),
  uploadDocument: (file: File, keepBoth = false) =>
    request<DocumentItem>("/documents", {
      method: "POST",
      body: fileForm(file, keepBoth ? { keepBoth: "true" } : {}),
    }),
  replaceDocument: (id: string, file: File) =>
    request<DocumentItem>(`/documents/${id}/replace`, { method: "POST", body: fileForm(file) }),
  deleteDocument: (id: string) => request<void>(`/documents/${id}`, { method: "DELETE" }),
  ask: (question: string) => request<ChatAnswer>("/chat", json({ question })),
};
