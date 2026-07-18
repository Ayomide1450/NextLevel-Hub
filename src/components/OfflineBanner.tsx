"use client";
import { useState, useEffect } from "react";
import { WifiOff } from "lucide-react";

/**
 * Listens for the browser's own online/offline events — no polling needed,
 * these fire natively when the connection actually changes. Shows a banner
 * while offline and automatically hides it the moment connectivity returns.
 */
export default function OfflineBanner() {
  const [isOffline, setIsOffline] = useState(false);

  useEffect(() => {
    function handleOffline() {
      setIsOffline(true);
    }
    function handleOnline() {
      setIsOffline(false);
    }
    setIsOffline(!navigator.onLine);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, []);

  if (!isOffline) return null;

  return (
    <div className="fixed bottom-0 inset-x-0 z-[100] bg-ink text-white text-sm py-2.5 px-4 flex items-center justify-center gap-2">
      <WifiOff size={15} />
      You&apos;re offline — reconnecting automatically once your connection is back.
    </div>
  );
}
