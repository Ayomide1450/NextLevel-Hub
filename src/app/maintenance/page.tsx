import { GraduationCap, Wrench } from "lucide-react";

// Shown for every request while MAINTENANCE_MODE=true — see middleware.ts.
export default function MaintenancePage() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-paper px-4">
      <div className="max-w-[440px] text-center">
        <div className="w-14 h-14 rounded-2xl bg-ink flex items-center justify-center mx-auto mb-6">
          <Wrench size={22} className="text-gold" />
        </div>
        <div className="flex items-center justify-center gap-2 font-display font-bold text-lg text-ink mb-4">
          <GraduationCap size={16} /> NextLevel Hub
        </div>
        <h1 className="font-display text-[26px] text-ink font-semibold mb-2">We&apos;ll be right back</h1>
        <p className="text-ink/65 text-[15px]">
          We&apos;re making some improvements behind the scenes. The platform is temporarily unavailable —
          check back shortly. Thanks for your patience.
        </p>
      </div>
    </div>
  );
}
