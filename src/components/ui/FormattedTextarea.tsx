"use client";
import { useRef, useState } from "react";
import { Bold, Italic, Underline, List, Eye, Pencil } from "lucide-react";
import { renderSimpleMarkdown } from "@/lib/simple-markdown";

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
 *
 * The Write/Preview toggle exists because these fields (Description,
 * Eligibility, Benefits, How to Apply...) are long enough that admins were
 * saving blind and only discovering how the bold/bullet formatting actually
 * rendered on the live page afterward — Preview uses the exact same
 * renderer the public site does, so what's shown here is what visitors see.
 */
export default function FormattedTextarea({
  value,
  onChange,
  minHeightClass = "min-h-[140px]",
  id,
  "aria-label": ariaLabel,
}: {
  value: string;
  onChange: (next: string) => void;
  minHeightClass?: string;
  id?: string;
  "aria-label"?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [mode, setMode] = useState<"write" | "preview">("write");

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

  // Keyboard shortcuts mirror every rich-text editor an admin has already
  // used elsewhere — Ctrl/Cmd+B and Ctrl/Cmd+I — so formatting long text
  // doesn't require reaching for the mouse every time.
  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    const mod = e.metaKey || e.ctrlKey;
    if (!mod) return;
    if (e.key === "b") {
      e.preventDefault();
      wrapSelection("**");
    } else if (e.key === "i") {
      e.preventDefault();
      wrapSelection("*");
    }
  }

  const buttons = [
    { icon: Bold, label: "Bold", onClick: () => wrapSelection("**") },
    { icon: Italic, label: "Italic", onClick: () => wrapSelection("*") },
    { icon: Underline, label: "Underline", onClick: () => wrapSelection("__") },
    { icon: List, label: "Bullet point", onClick: insertBulletAtLineStart },
  ];

  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <div className="flex gap-1 bg-muted rounded-lg p-1 w-fit">
          {buttons.map((b) => (
            <button
              key={b.label}
              type="button"
              onClick={b.onClick}
              disabled={mode === "preview"}
              aria-label={b.label}
              title={b.label}
              className="w-7 h-7 rounded-md flex items-center justify-center text-ink/65 hover:bg-white hover:text-ink transition-colors disabled:opacity-30 disabled:hover:bg-transparent"
            >
              <b.icon size={14} />
            </button>
          ))}
        </div>
        <div className="flex gap-1 bg-muted rounded-lg p-1 w-fit">
          <button
            type="button"
            onClick={() => setMode("write")}
            className={`flex items-center gap-1 px-2.5 h-7 rounded-md text-xs font-semibold transition-colors ${mode === "write" ? "bg-white text-ink" : "text-ink/50 hover:text-ink"}`}
          >
            <Pencil size={12} /> Write
          </button>
          <button
            type="button"
            onClick={() => setMode("preview")}
            className={`flex items-center gap-1 px-2.5 h-7 rounded-md text-xs font-semibold transition-colors ${mode === "preview" ? "bg-white text-ink" : "text-ink/50 hover:text-ink"}`}
          >
            <Eye size={12} /> Preview
          </button>
        </div>
      </div>
      {mode === "write" ? (
        <textarea
          ref={ref}
          id={id}
          aria-label={ariaLabel}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          className={`w-full border-[1.5px] border-line-2 rounded-xl px-4 py-3 text-sm resize-y ${minHeightClass}`}
        />
      ) : (
        <div
          className={`w-full border-[1.5px] border-line-2 rounded-xl px-4 py-3 text-sm overflow-y-auto [&_ul]:list-disc [&_ul]:pl-5 [&_p]:mb-2 last:[&_p]:mb-0 ${minHeightClass}`}
          dangerouslySetInnerHTML={{
            __html: value.trim() ? renderSimpleMarkdown(value) : '<p class="text-ink/40">Nothing to preview yet.</p>',
          }}
        />
      )}
      <div className="flex justify-end mt-1">
        <span className="text-[11px] text-ink/35">{value.length.toLocaleString()} characters</span>
      </div>
    </div>
  );
}
