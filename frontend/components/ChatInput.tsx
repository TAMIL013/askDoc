"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { ArrowUp, Plus } from "lucide-react";

const LINE_HEIGHT = 24;
const MAX_LINES = 5;

interface Props {
  disabled: boolean;
  onSend: (text: string) => void;
  onAttach: () => void;
}

export default function ChatInput({ disabled, onSend, onAttach }: Props) {
  const [text, setText] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    const max = LINE_HEIGHT * MAX_LINES;
    el.style.height = `${Math.min(el.scrollHeight, max)}px`;
    el.style.overflowY = el.scrollHeight > max ? "auto" : "hidden";
  }, [text]);

  function submit() {
    const question = text.trim();
    if (!question || disabled) return;
    onSend(question);
    setText("");
  }

  return (
    <div className="flex items-end gap-2 rounded-3xl border border-line bg-white p-2 shadow-lg shadow-ink/5 transition focus-within:border-accent/40 focus-within:shadow-accent/10">
      <button
        onClick={onAttach}
        title="Upload a PDF"
        className="flex size-10 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-accent-soft hover:text-accent"
      >
        <Plus className="size-5" />
      </button>
      <textarea
        ref={ref}
        rows={1}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            submit();
          }
        }}
        placeholder="Ask a question about your documents…"
        style={{ lineHeight: `${LINE_HEIGHT}px` }}
        className="max-h-[120px] flex-1 resize-none bg-transparent py-2 text-[15px] outline-none placeholder:text-muted/70"
      />
      <button
        onClick={submit}
        disabled={!text.trim() || disabled}
        aria-label="Send"
        className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent text-white transition hover:bg-accent-strong disabled:bg-line disabled:text-muted"
      >
        <ArrowUp className="size-5" />
      </button>
    </div>
  );
}
