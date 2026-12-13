"use client";

import { useState } from "react";
import { Loader2, LockKeyhole, MessagesSquare } from "lucide-react";
import { firebaseConfigured, signInWithGoogle } from "@/lib/firebase";

function GoogleLogo() {
  return (
    <svg viewBox="0 0 48 48" className="size-5" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.6-.4-3.9z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z" />
    </svg>
  );
}

export default function LoginModal() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function signIn() {
    setBusy(true);
    setError("");
    try {
      await signInWithGoogle();
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code !== "auth/popup-closed-by-user" && code !== "auth/cancelled-popup-request") {
        setError("Sign-in failed. Please try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-ink/30 backdrop-blur-md" />
      <div className="animate-rise relative w-full max-w-sm rounded-3xl bg-white p-8 text-center shadow-2xl shadow-ink/10">
        <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-accent text-white shadow-md shadow-accent/30">
          <MessagesSquare className="size-6" />
        </div>
        <h2 className="mt-5 text-xl font-semibold tracking-tight">Welcome to DocChat</h2>
        <p className="mt-2 text-sm text-muted">
          Upload your documents and ask questions. Every answer shows where it came from.
        </p>
        {firebaseConfigured ? (
          <button
            onClick={signIn}
            disabled={busy}
            className="mt-7 flex w-full items-center justify-center gap-3 rounded-full border border-line bg-white px-5 py-3 text-sm font-medium transition hover:bg-canvas disabled:opacity-60"
          >
            {busy ? <Loader2 className="size-5 animate-spin" /> : <GoogleLogo />}
            Continue with Google
          </button>
        ) : (
          <p className="mt-7 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
            Sign-in isn't set up yet. Add the Firebase settings to frontend/.env.local.
          </p>
        )}
        {error && <p className="mt-3 text-sm text-red-700">{error}</p>}
        <p className="mt-6 flex items-center justify-center gap-1.5 text-xs text-muted">
          <LockKeyhole className="size-3.5" />
          Your documents are private to your account.
        </p>
      </div>
    </div>
  );
}
