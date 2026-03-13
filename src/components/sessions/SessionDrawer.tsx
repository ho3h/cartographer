"use client";

import { useEffect, useRef } from "react";
import SessionList from "./SessionList";

interface SessionDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectSession: (sessionId: string) => void;
  onDeleteSession: (sessionId: string) => void;
  onNewSession: () => void;
  currentSessionId: string | null;
}

export default function SessionDrawer({
  isOpen,
  onClose,
  onSelectSession,
  onDeleteSession,
  onNewSession,
  currentSessionId,
}: SessionDrawerProps) {
  const drawerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        drawerRef.current &&
        !drawerRef.current.contains(e.target as Node)
      ) {
        onClose();
      }
    };

    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div className="absolute inset-0 z-50 bg-black/40">
      <div
        ref={drawerRef}
        className="absolute left-0 top-0 h-full w-72 bg-[var(--background)] border-r border-[var(--panel-border)] flex flex-col shadow-xl"
      >
        <div className="flex items-center justify-between border-b border-[var(--panel-border)] px-4 py-3">
          <h2 className="text-sm font-medium text-zinc-300">Sessions</h2>
          <button
            onClick={onClose}
            className="text-zinc-500 hover:text-zinc-300 transition-colors text-lg"
          >
            &times;
          </button>
        </div>
        <div className="p-2">
          <button
            onClick={() => {
              onNewSession();
              onClose();
            }}
            className="w-full rounded-lg border border-dashed border-zinc-700 px-3 py-2 text-sm text-zinc-500 hover:text-zinc-300 hover:border-zinc-500 transition-colors"
          >
            + New session
          </button>
        </div>
        <div className="flex-1 overflow-y-auto">
          <SessionList
            onSelect={(id) => {
              onSelectSession(id);
              onClose();
            }}
            onDelete={onDeleteSession}
            currentSessionId={currentSessionId}
          />
        </div>
      </div>
    </div>
  );
}
