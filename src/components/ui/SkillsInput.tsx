"use client";
import { useState } from "react";

export default function SkillsInput({
  value,
  onChange,
  placeholder = "e.g. React, SQL, Figma — press Enter to add",
}: {
  value: string[];
  onChange: (skills: string[]) => void;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState("");

  function commit() {
    const skill = draft.trim();
    if (skill && !value.some((s) => s.toLowerCase() === skill.toLowerCase())) {
      onChange([...value, skill]);
    }
    setDraft("");
  }

  return (
    <div>
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-2">
          {value.map((skill, i) => (
            <span key={i} className="flex items-center gap-1.5 bg-muted text-ink/70 text-xs font-semibold px-2.5 py-1 rounded-full">
              {skill}
              <button
                type="button"
                onClick={() => onChange(value.filter((_, idx) => idx !== i))}
                className="text-ink/40 hover:text-coral"
                aria-label={`Remove ${skill}`}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}
      <input
        aria-label="Add a required skill"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            commit();
          }
        }}
        onBlur={commit}
        placeholder={placeholder}
        className="w-full border border-line-2 rounded-lg px-3.5 py-2.5 text-sm"
      />
    </div>
  );
}
