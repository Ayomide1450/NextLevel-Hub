"use client";
import { useRef, useEffect } from "react";
import { Bold, Italic, List, Link as LinkIcon } from "lucide-react";

// A minimal rich-text editor using the browser's native contentEditable +
// execCommand — no new dependency (no npm install possible here). This is
// enough for a reply box: bold, italic, bullet list, and links. execCommand
// is deprecated in spec terms but still functional across every major
// browser as of today; if that ever changes, this is the one place to swap
// in a real library later without touching anything else that calls it.
export default function RichTextEditor({ value, onChange, placeholder }: { value: string; onChange: (html: string) => void; placeholder: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Only sync from outside if it actually differs — prevents the cursor
    // jumping to the start every time the parent re-renders mid-typing.
    if (ref.current && ref.current.innerHTML !== value) {
      ref.current.innerHTML = value;
    }
  }, [value]);

  function exec(command: string, arg?: string) {
    document.execCommand(command, false, arg);
    ref.current?.focus();
    onChange(ref.current?.innerHTML || "");
  }

  function handleLink() {
    const url = window.prompt("Link URL:");
    if (url) exec("createLink", url);
  }

  return (
    <div className="border border-line-2 rounded-lg overflow-hidden">
      <div className="flex items-center gap-1 border-b border-line-2 bg-muted px-2 py-1.5">
        <button type="button" onClick={() => exec("bold")} className="p-1.5 rounded hover:bg-white text-ink/65" title="Bold">
          <Bold size={13} />
        </button>
        <button type="button" onClick={() => exec("italic")} className="p-1.5 rounded hover:bg-white text-ink/65" title="Italic">
          <Italic size={13} />
        </button>
        <button type="button" onClick={() => exec("insertUnorderedList")} className="p-1.5 rounded hover:bg-white text-ink/65" title="Bullet list">
          <List size={13} />
        </button>
        <button type="button" onClick={handleLink} className="p-1.5 rounded hover:bg-white text-ink/65" title="Insert link">
          <LinkIcon size={13} />
        </button>
      </div>
      <div
        ref={ref}
        contentEditable
        onInput={() => onChange(ref.current?.innerHTML || "")}
        data-placeholder={placeholder}
        className="min-h-[100px] px-3 py-2.5 text-sm outline-none [&:empty]:before:content-[attr(data-placeholder)] [&:empty]:before:text-ink/40"
      />
    </div>
  );
}
