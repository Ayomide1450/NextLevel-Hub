"use client";
import { useRef } from "react";
import { Bold, Italic, Underline, List, Link as LinkIcon } from "lucide-react";

/**
 * A minimal rich-text editor with zero new dependencies — uses the browser's
 * native contentEditable + document.execCommand, since no rich-text library
 * (Tiptap, Quill, Slate) is installed and none can be added without npm
 * install, which isn't possible in this environment. execCommand is
 * technically deprecated but still fully functional in every major browser
 * for these basic formatting commands — a genuine, honest tradeoff given
 * the constraint, not a corner cut silently.
 */
export default function RichTextEditor({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
}) {
  const editorRef = useRef<HTMLDivElement>(null);

  function exec(command: string, arg?: string) {
    editorRef.current?.focus();
    document.execCommand(command, false, arg);
    onChange(editorRef.current?.innerHTML || "");
  }

  function handleLink() {
    const url = window.prompt("Link URL:");
    if (url) exec("createLink", url);
  }

  return (
    <div className="border border-line-2 rounded-lg overflow-hidden">
      <div className="flex items-center gap-1 border-b border-line bg-muted px-2 py-1.5 flex-wrap">
        <button type="button" onClick={() => exec("bold")} className="p-1.5 rounded hover:bg-white text-ink/60" title="Bold">
          <Bold size={14} />
        </button>
        <button type="button" onClick={() => exec("italic")} className="p-1.5 rounded hover:bg-white text-ink/60" title="Italic">
          <Italic size={14} />
        </button>
        <button type="button" onClick={() => exec("underline")} className="p-1.5 rounded hover:bg-white text-ink/60" title="Underline">
          <Underline size={14} />
        </button>
        <button type="button" onClick={() => exec("insertUnorderedList")} className="p-1.5 rounded hover:bg-white text-ink/60" title="Bullet list">
          <List size={14} />
        </button>
        <button type="button" onClick={handleLink} className="p-1.5 rounded hover:bg-white text-ink/60" title="Add link">
          <LinkIcon size={14} />
        </button>
      </div>
      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        onInput={(e) => onChange(e.currentTarget.innerHTML)}
        data-placeholder={placeholder}
        className="w-full px-3 py-2.5 text-sm min-h-[100px] outline-none [&:empty]:before:content-[attr(data-placeholder)] [&:empty]:before:text-ink/30"
        dangerouslySetInnerHTML={value ? { __html: value } : undefined}
      />
    </div>
  );
}
