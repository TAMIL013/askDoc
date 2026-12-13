"use client";

import { useState } from "react";
import { LogOut, MessagesSquare } from "lucide-react";
import type { User } from "@/lib/types";

interface Props {
  user: User | null;
  onLogout: () => void;
}

export default function TopBar({ user, onLogout }: Props) {
  const [menuOpen, setMenuOpen] = useState(false);
  const initials = (user?.name || "You")
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-white/80 backdrop-blur">
      <div className="flex h-16 items-center justify-between px-6">
        <div className="flex items-center gap-2.5">
          <div className="flex size-9 items-center justify-center rounded-xl bg-accent text-white shadow-sm shadow-accent/30">
            <MessagesSquare className="size-[18px]" />
          </div>
          <span className="text-[17px] font-semibold tracking-tight">DocChat</span>
        </div>

        <div className="relative">
          <button
            onClick={() => setMenuOpen((open) => !open)}
            className="flex size-9 items-center justify-center overflow-hidden rounded-full bg-accent-soft text-sm font-semibold text-accent ring-2 ring-white transition hover:ring-accent/30"
            aria-label="Account"
          >
            {user?.picture ? (
              <img src={user.picture} alt="" className="size-full object-cover" referrerPolicy="no-referrer" />
            ) : (
              initials
            )}
          </button>
          {menuOpen && (
            <div className="animate-rise absolute right-0 mt-2 w-60 rounded-2xl border border-line bg-white p-2 shadow-xl shadow-ink/5">
              <div className="px-3 py-2">
                <p className="truncate text-sm font-medium">{user?.name ?? "Not signed in"}</p>
                {user && <p className="truncate text-xs text-muted">{user.email}</p>}
              </div>
              {user && (
                <button
                  onClick={() => {
                    setMenuOpen(false);
                    onLogout();
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm text-muted transition hover:bg-canvas hover:text-ink"
                >
                  <LogOut className="size-4" />
                  Log out
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
