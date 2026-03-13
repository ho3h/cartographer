"use client";

import { BenchmarkPanel } from "@/components/benchmark/BenchmarkPanel";
import Link from "next/link";

export default function BenchmarkPage() {
  return (
    <div className="min-h-screen bg-[var(--background)]">
      <div className="fixed top-4 left-4 z-20">
        <Link
          href="/"
          className="text-sm text-zinc-500 hover:text-zinc-300 transition-colors"
        >
          &larr; Back
        </Link>
      </div>
      <BenchmarkPanel />
    </div>
  );
}
