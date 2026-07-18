import crypto from "crypto";

// RFC 6238 (TOTP) built on RFC 4226 (HOTP), implemented from scratch using
// only Node's built-in `crypto` module — no otplib/speakeasy package, since
// this environment can't run `npm install`. This is the same algorithm every
// authenticator app (Google Authenticator, Authy, 1Password, etc.) uses, so
// a secret generated here works in any of them.

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const STEP_SECONDS = 30;
const CODE_DIGITS = 6;

function base32Encode(buffer: Buffer): string {
  let bits = "";
  for (const byte of buffer) bits += byte.toString(2).padStart(8, "0");
  let output = "";
  for (let i = 0; i + 5 <= bits.length; i += 5) {
    output += BASE32_ALPHABET[parseInt(bits.slice(i, i + 5), 2)];
  }
  // Any leftover bits (<5) are padded with zeros to form the final character
  const remainder = bits.length % 5;
  if (remainder > 0) {
    const lastChunk = bits.slice(bits.length - remainder).padEnd(5, "0");
    output += BASE32_ALPHABET[parseInt(lastChunk, 2)];
  }
  return output;
}

function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/=+$/, "");
  let bits = "";
  for (const char of clean) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index === -1) continue; // skip separators/whitespace some apps display them with
    bits += index.toString(2).padStart(5, "0");
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  return Buffer.from(bytes);
}

function hotp(secret: Buffer, counter: number): string {
  const counterBuffer = Buffer.alloc(8);
  // Counter is a 64-bit big-endian integer — Node's Buffer only has 32-bit
  // write methods, so the low 32 bits go in the second half, high half stays
  // zero (won't matter for centuries given a 30s step).
  counterBuffer.writeUInt32BE(counter, 4);

  const hmac = crypto.createHmac("sha1", secret).update(counterBuffer).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  return (binary % 10 ** CODE_DIGITS).toString().padStart(CODE_DIGITS, "0");
}

/** Generates a new random secret, base32-encoded for entry into an authenticator app. */
export function generateTotpSecret(): string {
  return base32Encode(crypto.randomBytes(20));
}

/** The otpauth:// URI an authenticator app can also accept directly (some support pasting this). */
export function buildOtpAuthUri(secret: string, accountEmail: string): string {
  const issuer = encodeURIComponent("NextLevel Hub");
  const label = encodeURIComponent(`NextLevel Hub:${accountEmail}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}&digits=${CODE_DIGITS}&period=${STEP_SECONDS}`;
}

/**
 * Verifies a 6-digit code against the secret, tolerating +/- 1 time step
 * (30s each way) for clock drift between the server and the person's phone —
 * without this tolerance, a code entered right at a 30-second boundary would
 * fail unpredictably.
 */
export function verifyTotpCode(base32Secret: string, code: string): boolean {
  if (!/^\d{6}$/.test(code)) return false;
  const secret = base32Decode(base32Secret);
  const currentCounter = Math.floor(Date.now() / 1000 / STEP_SECONDS);

  for (const drift of [-1, 0, 1]) {
    if (hotp(secret, currentCounter + drift) === code) return true;
  }
  return false;
}
