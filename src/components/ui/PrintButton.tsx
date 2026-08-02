"use client";
import Link from "next/link";
import { Printer, ArrowLeft } from "lucide-react";

export default function PrintButton() {
  return (
    <div className="flex items-center justify-between">
      <Link href="/app/applications" className="font-mono text-[13px] text-ink/65 font-semibold flex items-center gap-1.5">
        <ArrowLeft size={14} /> Back to Applications
      </Link>
      <button
        onClick={() => window.print()}
        className="flex items-center gap-2 bg-ink text-white text-sm font-semibold px-4 py-2 rounded-lg"
      >
        <Printer size={14} /> Print / Save as PDF
      </button>
    </div>
  );
}
