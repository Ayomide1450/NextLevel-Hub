// Validates a file's actual bytes against its claimed MIME type via magic-byte
// signatures. The multipart Content-Type a browser sends is attacker-declared
// — a non-browser client (curl/script) can set it to anything regardless of
// the real file contents, and the app's own upload allowlists only ever
// checked that declared value, never the bytes themselves.
//
// For zip-based formats (docx) this only proves "genuinely a zip container,"
// not "genuinely a valid Word document" — that's not derivable from magic
// bytes alone. It still rules out anything that isn't zip-based masquerading
// as one, which is the realistic attack this closes.
const SIGNATURES: Record<string, (buf: Buffer) => boolean> = {
  "image/jpeg": (buf) => buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff,
  "image/png": (buf) => buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  "image/webp": (buf) => buf.length >= 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP",
  "application/pdf": (buf) => buf.length >= 5 && buf.subarray(0, 5).toString("ascii") === "%PDF-",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": (buf) =>
    buf.length >= 4 && [0x504b0304, 0x504b0506, 0x504b0708].includes(buf.readUInt32BE(0)),
  // Legacy .doc — OLE compound file signature.
  "application/msword": (buf) => buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])),
  // EBML header — shared by webm and matroska generally, so this proves
  // "an EBML container", not specifically "a playable webm video". Same
  // caveat as docx/zip above, and the same realistic attack closed.
  "video/webm": (buf) => buf.length >= 4 && buf.readUInt32BE(0) === 0x1a45dfa3,
  // ISO base media format: a 4-byte box size, then the literal "ftyp" box
  // type. The size field varies by encoder, so only the box type at offset
  // 4 is checked — this covers mp4/m4v/mov, which is exactly the set
  // Safari's MediaRecorder emits.
  "video/mp4": (buf) => buf.length >= 12 && buf.subarray(4, 8).toString("ascii") === "ftyp",
};

/**
 * True if `buffer`'s actual bytes match the signature for `declaredType`.
 * A type with no known signature is treated as unverifiable (returns true)
 * rather than rejected — callers pair this with their own MIME allowlist,
 * this is a second, content-based layer on top of it, not a replacement.
 */
export function matchesDeclaredType(buffer: Buffer, declaredType: string): boolean {
  const check = SIGNATURES[declaredType];
  return check ? check(buffer) : true;
}

/** Thrown for an expected, user-facing upload rejection (wrong file content) —
 * distinct from a genuine infra failure, so callers can return 400 with the
 * real reason instead of every upload route's generic 500 "try again". */
export class FileValidationError extends Error {}
