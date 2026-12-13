"use client";

import { useEffect, useRef } from "react";
import { Sparkles } from "lucide-react";
import ChatInput from "./ChatInput";
import ChatMessage from "./ChatMessage";
import FileUpload from "./FileUpload";
import type { DocumentItem, Message } from "@/lib/types";

interface Props {
  messages: Message[];
  documents: DocumentItem[];
  thinking: boolean;
  onAsk: (question: string) => void;
  onAttach: () => void;
  onUploaded: (doc: DocumentItem, replaced: boolean) => void;
}

export default function Chat({ messages, documents, thinking, onAsk, onAttach, onUploaded }: Props) {
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, thinking]);

  const empty = messages.length === 0;

  return (
    <section className="flex min-h-0 flex-col">
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto flex min-h-full max-w-3xl flex-col px-2 py-6">
          {empty && documents.length === 0 && (
            <div className="my-auto">
              <h1 className="text-center text-3xl font-semibold tracking-tight">Chat with your documents</h1>
              <p className="mx-auto mt-3 max-w-md text-center text-muted">
                Upload a PDF, then ask anything. Every answer cites the file and page it came from.
              </p>
              <div className="mx-auto mt-8 max-w-xl">
                <FileUpload onUploaded={onUploaded} />
              </div>
            </div>
          )}

          {empty && documents.length > 0 && (
            <div className="my-auto text-center">
              <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-accent-soft text-accent">
                <Sparkles className="size-5" />
              </div>
              <h1 className="mt-4 text-2xl font-semibold tracking-tight">What would you like to know?</h1>
              <p className="mt-2 text-muted">Ask about anything in your documents.</p>
            </div>
          )}

          {!empty && (
            <div className="space-y-6">
              {messages.map((m) => (
                <ChatMessage key={m.id} message={m} />
              ))}
              {thinking && (
                <div className="flex gap-3">
                  <div className="flex size-8 items-center justify-center rounded-full bg-accent-soft text-accent">
                    <Sparkles className="size-4" />
                  </div>
                  <div className="flex items-center gap-1 pt-1">
                    {[0, 1, 2].map((i) => (
                      <span
                        key={i}
                        className="size-1.5 animate-bounce rounded-full bg-accent/60"
                        style={{ animationDelay: `${i * 150}ms` }}
                      />
                    ))}
                  </div>
                </div>
              )}
              <div ref={endRef} />
            </div>
          )}
        </div>
      </div>

      <div className="mx-auto w-full max-w-3xl pt-2">
        <ChatInput disabled={thinking} onSend={onAsk} onAttach={onAttach} />
        <p className="mt-2 text-center text-xs text-muted">
          Answers come only from your documents. Check the cited pages for anything important.
        </p>
      </div>
    </section>
  );
}
