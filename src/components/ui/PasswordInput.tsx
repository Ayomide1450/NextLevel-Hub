"use client";
import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";

// Reusable password field with a show/hide toggle — previously every
// password input across login/signup/reset was plain text-hidden with no
// way to check what you typed, on both mobile and desktop.
export default function PasswordInput({
  id,
  name,
  value,
  onChange,
  placeholder,
  required,
  autoFocus,
  autoComplete,
  "aria-label": ariaLabel,
  className,
  dark,
}: {
  id?: string;
  name?: string;
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  placeholder?: string;
  required?: boolean;
  autoFocus?: boolean;
  autoComplete?: string;
  "aria-label"?: string;
  className?: string;
  dark?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const defaultClassName = dark
    ? "w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-white/30 outline-none focus:border-gold/50"
    : "w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm";

  return (
    <div className="relative">
      <input
        id={id}
        name={name}
        type={visible ? "text" : "password"}
        required={required}
        autoFocus={autoFocus}
        autoComplete={autoComplete}
        aria-label={ariaLabel}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        className={`${className ?? defaultClassName} pr-11`}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? "Hide password" : "Show password"}
        className={`absolute right-3 top-1/2 -translate-y-1/2 ${dark ? "text-white/40 hover:text-white/70" : "text-ink/40 hover:text-ink/70"}`}
      >
        {visible ? <EyeOff size={17} /> : <Eye size={17} />}
      </button>
    </div>
  );
}
