"use client";
import { useRef } from "react";

/**
 * A single numeric-code field (2FA, device verification, email verification)
 * that fires onComplete the instant the code reaches its full length —
 * callers use this to auto-submit without waiting for Enter or a button
 * click. A ref (not state) tracks which value we've already fired for, so a
 * re-render at the same length doesn't call onComplete twice, and clearing
 * even one digit re-arms it — typing the same code back in fires again,
 * which matters for retrying after a wrong-code error.
 */
export default function CodeInput({
  id,
  name,
  value,
  onChange,
  onComplete,
  length = 6,
  placeholder,
  autoFocus,
  required,
  disabled,
  dark,
  className,
}: {
  id?: string;
  name?: string;
  value: string;
  onChange: (value: string) => void;
  onComplete: (value: string) => void;
  length?: number;
  placeholder?: string;
  autoFocus?: boolean;
  required?: boolean;
  disabled?: boolean;
  dark?: boolean;
  className?: string;
}) {
  const firedForRef = useRef<string | null>(null);

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    const digits = e.target.value.replace(/\D/g, "").slice(0, length);
    onChange(digits);
    if (digits.length === length) {
      if (firedForRef.current !== digits) {
        firedForRef.current = digits;
        onComplete(digits);
      }
    } else {
      firedForRef.current = null;
    }
  }

  return (
    <input
      id={id}
      name={name}
      type="text"
      inputMode="numeric"
      autoComplete="one-time-code"
      maxLength={length}
      required={required}
      disabled={disabled}
      autoFocus={autoFocus}
      value={value}
      onChange={handleChange}
      placeholder={placeholder ?? "6-digit code"}
      className={
        className ??
        (dark
          ? "w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-white/30 outline-none focus:border-gold/50 tracking-[0.3em] text-center"
          : "w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm tracking-widest")
      }
    />
  );
}
