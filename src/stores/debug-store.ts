import { create } from "zustand";

export interface ClientDebugLog {
  id: string;
  sessionId: string;
  timestamp: number;
  level: "info" | "warn" | "error" | "debug";
  category: string;
  message: string;
  data?: Record<string, unknown>;
}

interface DebugState {
  logs: ClientDebugLog[];
  addLogs: (logs: ClientDebugLog[]) => void;
  addLog: (log: Omit<ClientDebugLog, "id" | "timestamp">) => void;
  clear: () => void;
}

let counter = 0;

export const useDebugStore = create<DebugState>((set) => ({
  logs: [],
  addLogs: (newLogs) =>
    set((s) => ({ logs: [...s.logs, ...newLogs] })),
  addLog: (partial) =>
    set((s) => ({
      logs: [
        ...s.logs,
        {
          ...partial,
          id: `client_${Date.now()}_${++counter}`,
          timestamp: Date.now(),
        },
      ],
    })),
  clear: () => set({ logs: [] }),
}));
