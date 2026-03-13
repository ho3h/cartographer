import { create } from "zustand";
import type { Message, BranchOption } from "@/types";
import type { TranscriptEntry } from "@/lib/interview/types";

export type ActiveInterviewMode = "text" | "qa" | "monologue" | null;

interface InterviewState {
  sessionId: string | null;
  messages: Message[];
  isStreaming: boolean;
  pendingBranches: BranchOption[] | null;
  transcript: TranscriptEntry[];
  interviewMode: ActiveInterviewMode;
  setSessionId: (id: string) => void;
  addMessage: (msg: Message) => void;
  appendToLastMessage: (text: string) => void;
  trimLastMessage: () => void;
  markLastMessageAsReflection: () => void;
  setStreaming: (val: boolean) => void;
  setPendingBranches: (branches: BranchOption[] | null) => void;
  addTranscriptEntry: (entry: TranscriptEntry) => void;
  setInterviewMode: (mode: ActiveInterviewMode) => void;
  loadSession: (sessionId: string, messages: Message[], transcript?: TranscriptEntry[]) => void;
  reset: () => void;
}

export const useInterviewStore = create<InterviewState>()((set) => ({
  sessionId: null,
  messages: [],
  isStreaming: false,
  pendingBranches: null,
  transcript: [],
  interviewMode: null,
  setSessionId: (id) => set({ sessionId: id }),
  addMessage: (msg) => set((s) => ({ messages: [...s.messages, msg] })),
  appendToLastMessage: (text) =>
    set((s) => {
      const msgs = [...s.messages];
      const last = msgs[msgs.length - 1];
      if (last && last.role === "assistant") {
        msgs[msgs.length - 1] = { ...last, content: last.content + text };
      }
      return { messages: msgs };
    }),
  trimLastMessage: () =>
    set((s) => {
      const msgs = [...s.messages];
      const last = msgs[msgs.length - 1];
      if (last && last.role === "assistant") {
        const trimmed = last.content.trimEnd();
        if (trimmed !== last.content) {
          msgs[msgs.length - 1] = { ...last, content: trimmed };
          return { messages: msgs };
        }
      }
      return s;
    }),
  markLastMessageAsReflection: () =>
    set((s) => {
      const msgs = [...s.messages];
      const last = msgs[msgs.length - 1];
      if (last && last.role === "assistant") {
        msgs[msgs.length - 1] = { ...last, isReflection: true };
      }
      return { messages: msgs };
    }),
  setStreaming: (val) => set({ isStreaming: val }),
  setPendingBranches: (branches) => set({ pendingBranches: branches }),
  addTranscriptEntry: (entry) =>
    set((s) => ({ transcript: [...s.transcript, entry] })),
  setInterviewMode: (mode) => set({ interviewMode: mode }),
  loadSession: (sessionId, messages, transcript) =>
    set({ sessionId, messages, isStreaming: false, pendingBranches: null, transcript: transcript || [], interviewMode: null }),
  reset: () =>
    set({
      sessionId: null,
      messages: [],
      isStreaming: false,
      pendingBranches: null,
      transcript: [],
      interviewMode: null,
    }),
}));
