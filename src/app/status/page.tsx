"use client";
import { useState, useEffect } from "react";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import { CheckCircle2, AlertCircle, AlertTriangle, XCircle, Loader2 } from "lucide-react";

type ServiceStatus = "operational" | "degraded" | "partial_outage" | "major_outage";
type Service = { name: string; status: ServiceStatus };

const STATUS_DISPLAY: Record<ServiceStatus, { label: string; color: string; icon: typeof CheckCircle2 }> = {
  operational: { label: "Operational", color: "text-teal", icon: CheckCircle2 },
  degraded: { label: "Degraded Performance", color: "text-gold-deep", icon: AlertCircle },
  partial_outage: { label: "Partial Outage", color: "text-coral", icon: AlertTriangle },
  major_outage: { label: "Major Outage", color: "text-coral", icon: XCircle },
};

export default function StatusPage() {
  const [services, setServices] = useState<Service[] | null>(null);
  const [overall, setOverall] = useState<ServiceStatus>("operational");
  const [checkedAt, setCheckedAt] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      try {
        const res = await fetch("/api/status");
        const data = await res.json();
        setServices(data.services);
        setOverall(data.overall);
        setCheckedAt(data.checkedAt);
      } catch {
        setServices([]);
      }
    }
    load();
    const interval = setInterval(load, 30000); // refresh every 30s
    return () => clearInterval(interval);
  }, []);

  const overallDisplay = STATUS_DISPLAY[overall];

  return (
    <div>
      <Navbar />
      <main>
      <section className="max-w-[720px] mx-auto px-4 sm:px-8 py-12 sm:py-16">
        <h1 className="font-display text-[28px] sm:text-[32px] text-ink font-semibold mb-2">System Status</h1>
        <p className="text-ink/65 text-sm mb-8">Live status, refreshed automatically every 30 seconds.</p>

        {services === null ? (
          <div className="flex items-center gap-2 text-ink/65 text-sm py-10 justify-center">
            <Loader2 size={16} className="animate-spin" /> Checking systems...
          </div>
        ) : (
          <>
            <div className={`flex items-center gap-3 bg-white border border-line rounded-2xl p-5 mb-6`}>
              <overallDisplay.icon size={22} className={overallDisplay.color} />
              <div>
                <div className="font-semibold text-ink">
                  {overall === "operational" ? "All systems operational" : overallDisplay.label}
                </div>
                {checkedAt && <div className="text-xs text-ink/65">Last checked {new Date(checkedAt).toLocaleTimeString()}</div>}
              </div>
            </div>

            <div className="bg-white border border-line rounded-2xl overflow-hidden">
              {services.map((s, i) => {
                const d = STATUS_DISPLAY[s.status];
                return (
                  <div key={s.name} className={`flex items-center justify-between px-5 py-4 ${i !== services.length - 1 ? "border-b border-line" : ""}`}>
                    <span className="text-sm font-medium text-ink">{s.name}</span>
                    <span className={`flex items-center gap-1.5 text-xs font-semibold ${d.color}`}>
                      <d.icon size={13} /> {d.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>
      </main>
      <Footer />
    </div>
  );
}
