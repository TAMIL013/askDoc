"use client";

import { CheckCircle2, Clock, FileText, Files, Loader2, RefreshCw, Trash2, TriangleAlert } from "lucide-react";
import type { DocumentItem } from "@/lib/types";

interface Props {
  documents: DocumentItem[];
  onReplace: (doc: DocumentItem) => void;
  onDelete: (doc: DocumentItem) => void;
}

function Status({ doc }: { doc: DocumentItem }) {
  if (doc.status === "processing") {
    return (
      <span className="flex items-center gap-1 text-xs text-amber-700">
        <Loader2 className="size-3 animate-spin" />
        Processing
      </span>
    );
  }
  if (doc.status === "failed") {
    return (
      <span className="flex items-center gap-1 text-xs text-red-700" title={doc.error ?? undefined}>
        <TriangleAlert className="size-3" />
        Failed
      </span>
    );
  }
  return (
    <span className="flex items-center gap-1 text-xs text-accent">
      <CheckCircle2 className="size-3" />
      Ready
    </span>
  );
}

function FreeTierNote() {
  return (
    <div className="m-3 mt-0 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs leading-relaxed text-amber-900">
      <p className="flex items-center gap-1.5 font-semibold">
        <Clock className="size-3.5" />
        Why processing takes a while
      </p>
      <p className="mt-1.5">
        This demo uses the <strong>free tier of Voyage AI</strong> to turn your document into searchable vectors. The free
        tier allows only <strong>3 requests per minute</strong>, so a long PDF is sent in small batches with pauses in
        between. A big document can take several minutes.
      </p>
      <p className="mt-1.5">
        With a paid Voyage plan the same document is ready in seconds; nothing else in the app changes. You can keep
        asking about your ready documents meanwhile.
      </p>
    </div>
  );
}

export default function DocumentsPanel({ documents, onReplace, onDelete }: Props) {
  return (
    <aside className="flex min-h-0 flex-1 flex-col rounded-3xl border border-line bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-line px-5 py-4">
        <h2 className="font-semibold tracking-tight">Your documents</h2>
        <span className="rounded-full bg-canvas px-2.5 py-0.5 font-mono text-xs text-muted">{documents.length}</span>
      </div>

      {documents.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <div className="flex size-12 items-center justify-center rounded-2xl bg-canvas text-muted">
            <Files className="size-5" />
          </div>
          <p className="text-sm text-muted">No documents yet. Upload a PDF to start chatting.</p>
        </div>
      ) : (
        <ul className="flex-1 space-y-1 overflow-y-auto p-3">
          {documents.map((doc) => (
            <li
              key={doc.id}
              className="group flex items-center gap-3 rounded-2xl px-3 py-2.5 transition hover:bg-canvas"
            >
              <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600">
                <FileText className="size-[18px]" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium" title={doc.filename}>
                  {doc.filename}
                </p>
                <Status doc={doc} />
              </div>
              <div className="flex gap-0.5 opacity-60 transition group-hover:opacity-100">
                <button
                  onClick={() => onReplace(doc)}
                  disabled={doc.status === "processing"}
                  title="Upload a new version"
                  className="rounded-lg p-2 text-muted transition hover:bg-white hover:text-accent disabled:opacity-30"
                >
                  <RefreshCw className="size-4" />
                </button>
                <button
                  onClick={() => onDelete(doc)}
                  title="Delete"
                  className="rounded-lg p-2 text-muted transition hover:bg-white hover:text-red-600"
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {documents.some((d) => d.status === "processing") && <FreeTierNote />}
    </aside>
  );
}
