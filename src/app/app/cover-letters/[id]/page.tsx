"use client";
import { useState, useEffect } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";

export default function CoverLetterEditPage() {
  const params = useParams<{ id: string }>();
  const [content, setContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    fetch(`/api/cover-letters/${params.id}`)
      .then((r) => r.json())
      .then((data) => setContent(data.content || ""));
  }, [params.id]);

  async function save() {
    setSaving(true);
    await fetch(`/api/cover-letters/${params.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content }),
    });
    setSaving(false);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  return (
    <div>
      <Link href="/app/cover-letters" className="font-mono text-[13px] text-ink/60 font-semibold mb-6 inline-block">
        ← Back to Cover Letters
      </Link>

      <div className="flex justify-between items-center mb-5">
        <h2 className="font-display text-2xl text-ink font-semibold">Cover letter</h2>
        <button onClick={save} disabled={saving} className="bg-ink text-white font-semibold text-sm px-4 py-2.5 rounded-xl disabled:opacity-60">
          {saving ? "Saving..." : saved ? "Saved ✓" : "Save changes"}
        </button>
      </div>

      <textarea
        value={content}
        onChange={(e) => setContent(e.target.value)}
        className="w-full border border-line rounded-2xl p-6 text-sm leading-7 min-h-[420px] bg-white"
      />
    </div>
  );
}
