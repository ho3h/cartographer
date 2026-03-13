"use client";

import type { BranchOption } from "@/types";

interface BranchSelectorProps {
  options: BranchOption[];
  onSelect: (option: BranchOption) => void;
  disabled?: boolean;
}

export default function BranchSelector({
  options,
  onSelect,
  disabled,
}: BranchSelectorProps) {
  return (
    <div className="flex justify-start">
      <div className="max-w-[85%] space-y-2">
        <p className="text-xs text-zinc-500 pl-1">Choose a direction:</p>
        <div className="flex flex-col gap-2">
          {options.map((option) => (
            <button
              key={option.id}
              onClick={() => onSelect(option)}
              disabled={disabled}
              className="text-left rounded-xl border border-[var(--panel-border)] bg-[var(--ai-bubble)] px-4 py-3 hover:border-[var(--accent)] hover:bg-zinc-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <span className="text-sm font-medium text-zinc-200">
                {option.label}
              </span>
              <p className="text-xs text-zinc-500 mt-0.5">
                {option.description}
              </p>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
