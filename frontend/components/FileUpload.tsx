"use client";

import { useRef, useState } from "react";
import { CheckCircle2, CloudUpload, FileText, Loader2, TriangleAlert } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import type { DocumentItem } from "@/lib/types";

const MAX_BYTES = 20 * 1024 * 1024;

type Phase =
  | { name: "idle" }
  | { name: "uploading"; filename: string }
  | { name: "conflict"; file: File; existingId: string }
  | { name: "done"; filename: string }
  | { name: "error"; message: string };

interface Props {
  replaceId?: string;
  replaceName?: string;
  onUploaded: (doc: DocumentItem, replaced: boolean) => void;
}

export default function FileUpload({ replaceId, replaceName, onUploaded }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [phase, setPhase] = useState<Phase>({ name: "idle" });

  async function send(file: File, action: "upload" | "keepBoth" | "replace", targetId?: string) {
    setPhase({ name: "uploading", filename: file.name });
    try {
      const doc =
        action === "replace"
          ? await api.replaceDocument(targetId!, file)
          : await api.uploadDocument(file, action === "keepBoth");
      setPhase({ name: "done", filename: doc.filename });
      onUploaded({ ...doc, status: "processing" }, action === "replace");
    } catch (err) {
      if (err instanceof ApiError && err.code === "NAME_EXISTS") {
        setPhase({ name: "conflict", file, existingId: String(err.data.existingDocumentId) });
        return;
      }
      setPhase({ name: "error", message: err instanceof Error ? err.message : "Upload failed." });
    }
  }

  function pick(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      setPhase({ name: "error", message: "Only PDF files are supported." });
      return;
    }
    if (file.size > MAX_BYTES) {
      setPhase({ name: "error", message: "That file is over 20 MB." });
      return;
    }
    send(file, replaceId ? "replace" : "upload", replaceId);
  }

  if (phase.name === "conflict") {
    return (
      <div className="animate-rise rounded-2xl border border-line bg-white p-6">
        <p className="font-medium">“{phase.file.name}” already exists</p>
        <p className="mt-1 text-sm text-muted">Replace the old version, or keep both as separate files?</p>
        <div className="mt-5 flex gap-2">
          <button
            onClick={() => send(phase.file, "replace", phase.existingId)}
            className="rounded-full bg-accent px-4 py-2 text-sm font-medium text-white transition hover:bg-accent-strong"
          >
            Replace
          </button>
          <button
            onClick={() => send(phase.file, "keepBoth")}
            className="rounded-full border border-line px-4 py-2 text-sm font-medium transition hover:bg-canvas"
          >
            Keep both
          </button>
          <button
            onClick={() => setPhase({ name: "idle" })}
            className="ml-auto rounded-full px-4 py-2 text-sm text-muted transition hover:text-ink"
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  if (phase.name === "done") {
    return (
      <div className="animate-rise flex items-start gap-3 rounded-2xl border border-accent/20 bg-accent-soft p-5">
        <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-accent" />
        <div className="min-w-0">
          <p className="truncate font-medium">{phase.filename} uploaded</p>
          <p className="mt-1 text-sm text-muted">
            We're reading it in the background. Long PDFs can take a few minutes. You can ask questions as soon as
            it's marked ready.
          </p>
          <button
            onClick={() => setPhase({ name: "idle" })}
            className="mt-3 text-sm font-medium text-accent hover:text-accent-strong"
          >
            Upload another
          </button>
        </div>
      </div>
    );
  }

  const uploading = phase.name === "uploading";

  return (
    <div>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (!uploading) pick(e.dataTransfer.files);
        }}
        onClick={() => !uploading && inputRef.current?.click()}
        className={`group flex cursor-pointer flex-col items-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition ${
          dragging ? "border-accent bg-accent-soft" : "border-line bg-white hover:border-accent/50 hover:bg-accent-soft/40"
        } ${uploading ? "pointer-events-none" : ""}`}
      >
        <div className="flex size-14 items-center justify-center rounded-2xl bg-accent-soft text-accent transition group-hover:scale-105">
          {uploading ? <Loader2 className="size-6 animate-spin" /> : <CloudUpload className="size-6" />}
        </div>
        {uploading ? (
          <>
            <p className="mt-4 font-medium">Uploading…</p>
            <p className="mt-1 flex items-center gap-1.5 text-sm text-muted">
              <FileText className="size-4" />
              {phase.filename}
            </p>
          </>
        ) : (
          <>
            <p className="mt-4 font-medium">
              {replaceName ? `Drop the new version of ${replaceName}` : "Drop a PDF here"}
            </p>
            <p className="mt-1 text-sm text-muted">
              or <span className="font-medium text-accent">browse your files</span>
            </p>
            <p className="mt-4 font-mono text-xs text-muted">PDF · up to 20 MB · 100 pages</p>
          </>
        )}
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={(e) => {
            pick(e.target.files);
            e.target.value = "";
          }}
        />
      </div>
      {phase.name === "error" && (
        <p className="animate-rise mt-3 flex items-center gap-2 text-sm text-red-700">
          <TriangleAlert className="size-4 shrink-0" />
          {phase.message}
        </p>
      )}
    </div>
  );
}
