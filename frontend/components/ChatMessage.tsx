import { CheckCircle2, FileText, Info, Sparkles, TriangleAlert } from "lucide-react";
import type { Message } from "@/lib/types";

function withCitationMarks(text: string) {
  return text.split(/(\[\d+\])/g).map((part, i) =>
    /^\[\d+\]$/.test(part) ? (
      <sup
        key={i}
        className="mx-0.5 rounded-md bg-accent-soft px-1 py-px font-mono text-[10px] font-semibold text-accent"
      >
        {part.slice(1, -1)}
      </sup>
    ) : (
      part
    ),
  );
}

export default function ChatMessage({ message }: { message: Message }) {
  if (message.role === "notice") {
    const Icon = message.tone === "success" ? CheckCircle2 : message.tone === "error" ? TriangleAlert : Info;
    const color =
      message.tone === "success"
        ? "border-accent/20 bg-accent-soft text-accent-strong"
        : message.tone === "error"
          ? "border-red-200 bg-red-50 text-red-800"
          : "border-line bg-white text-muted";
    return (
      <div className="animate-rise flex justify-center">
        <p className={`flex max-w-lg items-start gap-2 rounded-2xl border px-4 py-2.5 text-sm ${color}`}>
          <Icon className="mt-0.5 size-4 shrink-0" />
          {message.text}
        </p>
      </div>
    );
  }

  if (message.role === "user") {
    return (
      <div className="animate-rise flex justify-end">
        <p className="max-w-[80%] whitespace-pre-wrap rounded-3xl rounded-br-lg bg-ink px-4 py-2.5 text-[15px] text-white">
          {message.text}
        </p>
      </div>
    );
  }

  return (
    <div className="animate-rise flex gap-3">
      <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
        <Sparkles className="size-4" />
      </div>
      <div className="min-w-0 flex-1 pt-1">
        <p className={`whitespace-pre-wrap text-[15px] leading-7 ${message.refused ? "text-muted" : ""}`}>
          {withCitationMarks(message.text)}
        </p>
        {message.citations.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {message.citations.map((c) => (
              <span
                key={c.number}
                className="flex items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1 text-xs text-muted"
              >
                <span className="font-mono font-semibold text-accent">{c.number}</span>
                <FileText className="size-3.5" />
                <span className="max-w-48 truncate">{c.filename}</span>
                <span className="font-mono">p.{c.page}</span>
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
