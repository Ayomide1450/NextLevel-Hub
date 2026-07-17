"use client";
import { useRef } from "react";
import { Bold, Italic, Underline, List } from "lucide-react";

/**
 * A plain textarea with a formatting toolbar above it, storing simple
 * markdown (**bold**, *italic*, __underline__, "- " bullets) rather than
 * real HTML — rendered back to actual formatting via renderSimpleMarkdown
 * wherever it's displayed (see simple-markdown.ts).
 *
 * Deliberately does NOT support font family or font size — those are a true
 * WYSIWYG-editor feature (needs a rich-text library, none is installed here,
 * and this environment can't run npm install to add one). This covers
 * bold/italic/underline/bullets, which is what's actually needed to make key
 * facts stand out in a listing description — not a full document editor.
 */
export default function FormattedTextarea({
  value,
  onChange,
  minHeightClass = "min-h-[140px]",
}: {
  value: string;
  onChange: (next: string) => void;
  minHeightClass?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);

  function wrapSelection(before: string, after: string = before) {
    const el = ref.current;
    if (!el) return;
    const { selectionStart, selectionEnd } = el;
    const selected = value.slice(selectionStart, selectionEnd) || "text";
    const next = value.slice(0, selectionStart) + before + selected + after + value.slice(selectionEnd);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(selectionStart + before.length, selectionStart + before.length + selected.length);
    });
  }

  function insertBulletAtLineStart() {
    const el = ref.current;
    if (!el) return;
    const { selectionStart } = el;
    const lineStart = value.lastIndexOf("\n", selectionStart - 1) + 1;
    const next = value.slice(0, lineStart) + "- " + value.slice(lineStart);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(selectionStart + 2, selectionStart + 2);
    });
  }

  const buttons = [
    { icon: Bold, label: "Bold", onClick: () => wrapSelection("**") },
    { icon: Italic, label: "Italic", onClick: () => wrapSelection("*") },
    { icon: Underline, label: "Underline", onClick: () => wrapSelection("__") },
    { icon: List, label: "Bullet point", onClick: insertBulletAtLineStart },
  ];

  return (
    <div>
      <div className="flex gap-1 mb-1.5 bg-muted rounded-lg p-1 w-fit">
        {buttons.map((b) => (
          <button
            key={b.label}
            type="button"
            onClick={b.onClick}
            aria-label={b.label}
            title={b.label}
            className="w-7 h-7 rounded-md flex items-center justify-center text-ink/60 hover:bg-white hover:text-ink transition-colors"
          >
            <b.icon size={14} />
          </button>
        ))}
      </div>
      <textarea
        ref={ref}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`w-full border-[1.5px] border-line-2 rounded-xl px-4 py-3 text-sm ${minHeightClass}`}
      />
    </div>
  );
}
