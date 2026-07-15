"use client";
import { Check, X } from "lucide-react";
import { PASSWORD_RULES } from "@/lib/password-strength";

/** Live checklist shown under a password field — updates as the person types. */
export default function PasswordStrengthChecklist({ password }: { password: string }) {
  return (
    <ul className="mt-1.5 space-y-1">
      {PASSWORD_RULES.map((rule) => {
        const met = rule.test(password);
        return (
          <li key={rule.label} className={`flex items-center gap-1.5 text-xs ${met ? "text-teal" : "text-ink/40"}`}>
            {met ? <Check size={12} /> : <X size={12} />}
            {rule.label}
          </li>
        );
      })}
    </ul>
  );
}
