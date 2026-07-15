// Shared password rules — used both for live client-side feedback (so people
// see which requirement they're missing before submitting) AND server-side
// enforcement (the client-side check can always be bypassed by calling the
// API directly, so the server must independently enforce the same rules).

export type PasswordCheck = { label: string; test: (pw: string) => boolean };

export const PASSWORD_RULES: PasswordCheck[] = [
  { label: "At least 8 characters", test: (pw) => pw.length >= 8 },
  { label: "One uppercase letter", test: (pw) => /[A-Z]/.test(pw) },
  { label: "One lowercase letter", test: (pw) => /[a-z]/.test(pw) },
  { label: "One number", test: (pw) => /[0-9]/.test(pw) },
  { label: "One symbol (e.g. ! @ # $ %)", test: (pw) => /[^A-Za-z0-9]/.test(pw) },
];

export function isPasswordStrongEnough(password: string): boolean {
  return PASSWORD_RULES.every((rule) => rule.test(password));
}
