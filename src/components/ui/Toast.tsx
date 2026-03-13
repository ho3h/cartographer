"use client";

import { create } from "zustand";
import { useEffect } from "react";

interface ToastItem {
  id: string;
  message: string;
  type: "success" | "error" | "info";
}

interface ToastState {
  toasts: ToastItem[];
  add: (message: string, type?: ToastItem["type"]) => void;
  remove: (id: string) => void;
}

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  add: (message, type = "info") => {
    const id = Math.random().toString(36).slice(2);
    set((s) => ({ toasts: [...s.toasts, { id, message, type }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 4000);
  },
  remove: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

export function toast(message: string, type?: ToastItem["type"]) {
  useToastStore.getState().add(message, type);
}

const TYPE_STYLES = {
  success: "bg-emerald-900/90 border-emerald-700 text-emerald-200",
  error: "bg-red-900/90 border-red-700 text-red-200",
  info: "bg-zinc-800/90 border-zinc-600 text-zinc-200",
};

function ToastItem({ toast: t }: { toast: ToastItem }) {
  const remove = useToastStore((s) => s.remove);

  useEffect(() => {
    const timer = setTimeout(() => remove(t.id), 4000);
    return () => clearTimeout(timer);
  }, [t.id, remove]);

  return (
    <div
      className={`rounded border px-4 py-2.5 text-sm shadow-lg backdrop-blur-sm animate-in slide-in-from-bottom-2 ${TYPE_STYLES[t.type]}`}
    >
      {t.message}
    </div>
  );
}

export default function ToastContainer() {
  const toasts = useToastStore((s) => s.toasts);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-[100] flex flex-col gap-2">
      {toasts.map((t) => (
        <ToastItem key={t.id} toast={t} />
      ))}
    </div>
  );
}
