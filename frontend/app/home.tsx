"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, MessagesSquare } from "lucide-react";
import Chat from "@/components/Chat";
import DocumentsPanel from "@/components/DocumentsPanel";
import FileUpload from "@/components/FileUpload";
import LoginModal from "@/components/LoginModal";
import Modal from "@/components/Modal";
import TopBar from "@/components/TopBar";
import { api, setUnauthorizedHandler } from "@/lib/api";
import { signOutUser, watchUser } from "@/lib/firebase";
import type { DocumentItem, Message, User } from "@/lib/types";

const POLL_MS = 3000;

let nextId = 0;
const newId = () => `m${++nextId}`;

export default function Home() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [docsLoaded, setDocsLoaded] = useState(false);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [thinking, setThinking] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [replaceTarget, setReplaceTarget] = useState<DocumentItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DocumentItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const statuses = useRef(new Map<string, DocumentItem["status"]>());

  const signedIn = user !== null;

  const notify = (text: string, tone: "info" | "success" | "error") =>
    setMessages((prev) => [...prev, { id: newId(), role: "notice", text, tone }]);

  const refreshDocuments = useCallback(async () => {
    try {
      const list = await api.listDocuments();
      for (const doc of list) {
        const before = statuses.current.get(doc.id);
        if (before === "processing" && doc.status === "ready") {
          notify(`${doc.filename} is ready. Ask me anything about it.`, "success");
        }
        if (before === "processing" && doc.status === "failed") {
          notify(`${doc.filename} couldn't be processed: ${doc.error ?? "unknown error"}`, "error");
        }
        statuses.current.set(doc.id, doc.status);
      }
      setDocuments(list);
    } catch {}
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => signOutUser());
    return watchUser((u) => {
      setUser(u);
      if (!u) {
        setDocsLoaded(false);
        setDocuments([]);
        setMessages([]);
        statuses.current.clear();
      }
      setAuthReady(true);
    });
  }, []);

  useEffect(() => {
    if (signedIn) refreshDocuments().finally(() => setDocsLoaded(true));
  }, [signedIn, refreshDocuments]);

  const processing = documents.some((d) => d.status === "processing");
  useEffect(() => {
    if (!processing) return;
    const timer = setInterval(refreshDocuments, POLL_MS);
    return () => clearInterval(timer);
  }, [processing, refreshDocuments]);

  function handleUploaded(doc: DocumentItem, replaced: boolean) {
    const oldName = documents.find((d) => d.id === doc.id)?.filename;
    statuses.current.set(doc.id, "processing");
    setDocuments((prev) => [doc, ...prev.filter((d) => d.id !== doc.id)]);
    notify(
      replaced
        ? `${oldName && oldName !== doc.filename ? `${oldName} was replaced by ${doc.filename}` : `New version of ${doc.filename} uploaded`}. The old version was removed right away, so no answer will come from it. I'll let you know when the new one is ready.`
        : `${doc.filename} uploaded. It's being processed in the background, and I'll let you know when it's ready.`,
      "info",
    );
    setUploadOpen(false);
    setReplaceTarget(null);
  }

  async function handleAsk(question: string) {
    setMessages((prev) => [...prev, { id: newId(), role: "user", text: question }]);
    setThinking(true);
    try {
      const answer = await api.ask(question);
      setMessages((prev) => [
        ...prev,
        { id: newId(), role: "assistant", text: answer.answer, citations: answer.citations, refused: answer.refused },
      ]);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Something went wrong.", "error");
    } finally {
      setThinking(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteDocument(deleteTarget.id);
      statuses.current.delete(deleteTarget.id);
      setDocuments((prev) => prev.filter((d) => d.id !== deleteTarget.id));
      notify(`${deleteTarget.filename} was deleted.`, "info");
      setDeleteTarget(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Delete failed.", "error");
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  async function handleLogout() {
    await signOutUser();
  }

  if (!authReady || (signedIn && !docsLoaded)) {
    return (
      <div className="flex h-dvh flex-col items-center justify-center gap-4">
        <div className="flex size-12 items-center justify-center rounded-2xl bg-accent text-white shadow-md shadow-accent/30">
          <MessagesSquare className="size-6" />
        </div>
        <p className="flex items-center gap-2 text-sm text-muted">
          <Loader2 className="size-4 animate-spin" />
          Loading your documents…
        </p>
      </div>
    );
  }

  return (
    <div className="flex h-dvh flex-col">
      <TopBar user={user} onLogout={handleLogout} />

      <main className="grid min-h-0 flex-1 gap-6 p-4 sm:p-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Chat
          messages={messages}
          documents={documents}
          thinking={thinking}
          onAsk={handleAsk}
          onAttach={() => setUploadOpen(true)}
          onUploaded={handleUploaded}
        />
        <div className="hidden min-h-0 lg:flex lg:flex-col">
          <DocumentsPanel documents={documents} onReplace={setReplaceTarget} onDelete={setDeleteTarget} />
        </div>
      </main>

      <Modal
        open={uploadOpen}
        title="Upload a document"
        description="Add a PDF to ask questions about it."
        onClose={() => setUploadOpen(false)}
      >
        <FileUpload onUploaded={handleUploaded} />
      </Modal>

      <Modal
        open={replaceTarget !== null}
        title="Upload a new version"
        description="Answers will come from the new version only. The old one is removed."
        onClose={() => setReplaceTarget(null)}
      >
        {replaceTarget && (
          <FileUpload replaceId={replaceTarget.id} replaceName={replaceTarget.filename} onUploaded={handleUploaded} />
        )}
      </Modal>

      <Modal
        open={deleteTarget !== null}
        title="Delete this document?"
        description={`${deleteTarget?.filename ?? ""} and everything taken from it will be removed. This can't be undone.`}
        onClose={() => !deleting && setDeleteTarget(null)}
      >
        <div className="flex justify-end gap-2">
          <button
            onClick={() => setDeleteTarget(null)}
            disabled={deleting}
            className="rounded-full border border-line px-4 py-2 text-sm font-medium transition hover:bg-canvas"
          >
            Cancel
          </button>
          <button
            onClick={handleDelete}
            disabled={deleting}
            className="rounded-full bg-red-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-red-700 disabled:opacity-60"
          >
            {deleting ? "Deleting…" : "Delete"}
          </button>
        </div>
      </Modal>

      {authReady && !signedIn && <LoginModal />}
    </div>
  );
}
