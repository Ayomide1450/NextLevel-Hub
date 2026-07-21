"use client";
import { useState } from "react";
import { Video, Mic, AlertTriangle } from "lucide-react";

// Requesting camera/mic permission on a clean, uncluttered screen BEFORE the
// Daily iframe loads — this is what prevents the exact issue seen in
// production: the browser's native permission prompt appearing on top of
// Daily's own already-loaded interface, creating a confusing double-overlay.
// Getting the permission decision out of the way first means Daily's iframe
// only ever loads once access is already settled one way or the other.
export default function InterviewRoom({ roomUrl, title, subtitle }: { roomUrl: string; title: string; subtitle: string }) {
  const [stage, setStage] = useState<"prejoin" | "joining" | "denied" | "in-room">("prejoin");

  async function handleJoin() {
    setStage("joining");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      // We only needed this to trigger/confirm the permission grant — Daily
      // requests its own stream once the iframe loads, so this one's done.
      stream.getTracks().forEach((track) => track.stop());
      setStage("in-room");
    } catch {
      setStage("denied");
    }
  }

  if (stage === "in-room") {
    return (
      <div className="min-h-screen bg-ink flex flex-col">
        <div className="px-4 sm:px-6 py-3 sm:py-4 flex justify-between items-center text-white">
          <div className="min-w-0">
            <h1 className="font-display text-base sm:text-lg font-semibold truncate">{title}</h1>
            <p className="text-white/50 text-xs">{subtitle}</p>
          </div>
        </div>
        <iframe
          src={roomUrl}
          allow="camera; microphone; fullscreen; display-capture; autoplay"
          className="flex-1 w-full border-0"
        />
        <div className="px-4 sm:px-6 py-2.5 text-center bg-ink border-t border-white/10">
          <p className="text-white/40 text-xs">
            Trouble joining? <a href="/contact" className="text-white/70 underline">Contact support</a>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-ink flex items-center justify-center px-4">
      <div className="max-w-sm text-center">
        <div className="flex justify-center gap-3 mb-6">
          <span className="w-11 h-11 rounded-xl bg-white/10 flex items-center justify-center"><Video size={18} className="text-white/70" /></span>
          <span className="w-11 h-11 rounded-xl bg-white/10 flex items-center justify-center"><Mic size={18} className="text-white/70" /></span>
        </div>
        <h1 className="font-display text-lg text-white font-semibold mb-1">{title}</h1>
        <p className="text-white/50 text-xs mb-6">{subtitle}</p>

        {stage === "denied" ? (
          <div className="bg-coral/10 border border-coral/30 rounded-xl p-4 text-left mb-5">
            <div className="flex items-center gap-2 text-coral text-sm font-semibold mb-1.5">
              <AlertTriangle size={14} /> Camera/mic access blocked
            </div>
            <p className="text-white/60 text-xs leading-relaxed">
              Tap the lock icon in your browser&apos;s address bar → Permissions → allow Camera and Microphone,
              then try again.
            </p>
          </div>
        ) : (
          <p className="text-white/50 text-xs mb-5">
            Your browser will ask for camera and microphone access — allow both to join.
          </p>
        )}

        <button
          onClick={handleJoin}
          disabled={stage === "joining"}
          className="bg-gold text-ink font-semibold text-sm px-6 py-3 rounded-xl disabled:opacity-60 hover:enabled:-translate-y-0.5 transition-all duration-300"
        >
          {stage === "joining" ? "Requesting access..." : stage === "denied" ? "Try again" : "Join interview"}
        </button>
      </div>
    </div>
  );
}
