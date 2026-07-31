"use client";
import { Check, X } from "lucide-react";
import { isValidEmail } from "@/lib/validate-email";

/**
 * A plain email input with a live valid/invalid indicator — same idea as
 * PasswordStrengthChecklist, just for email format. Only shows a checkmark
 * once something's actually been typed (an empty field isn't "invalid",
 * it's just untouched) — avoids flashing a red X before the person's typed
 * anything at all.
 */
export default function EmailField({
  id,
  name,
  value,
  onChange,
  placeholder = "you@email.com",
  required = true,
  autoComplete = "email",
}: {
  id: string;
  name: string;
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  placeholder?: string;
  required?: boolean;
  autoComplete?: string;
}) {
  const touched = value.length > 0;
  const valid = isValidEmail(value);

  return (
    <div className="relative">
      <input
        id={id}
        name={name}
        type="email"
        required={required}
        autoComplete={autoComplete}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 pr-9 text-sm"
      />
      {touched && (
        <span className="absolute right-3 top-1/2 -translate-y-1/2">
          {valid ? <Check size={16} className="text-teal" /> : <X size={16} className="text-coral" />}
        </span>
      )}
    </div>
  );
}
