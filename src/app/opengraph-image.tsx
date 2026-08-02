import { ImageResponse } from "next/og";

// Next.js's built-in dynamic OG image generation — renders styled JSX to a
// real PNG at request time. This is a genuine, code-only image (not a
// static asset), which matters here since there's no image-generation tool
// available to produce a custom designed graphic — this achieves the same
// end result (a real, on-brand preview image) using only code.
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
// Forces this to render per-request instead of being baked into a static
// file at build time. Turbopack's static-prerendering pass for this route
// hits a sharp/libvips native-binding error during `next build` that does
// NOT reproduce at request time (verified: a live dev-server request returns
// a correct 1200x630 RGBA PNG) — a build-time-only Next 16/Turbopack quirk,
// not a bug in this code. OG image crawlers (Twitter/Facebook/etc.) always
// fetch this live over HTTP anyway, so there's no real difference in what
// they see, only that it's generated on request instead of pre-baked.
export const dynamic = "force-dynamic";

export default async function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "80px",
          background: "linear-gradient(160deg, #12203B 0%, #1a2d52 100%)",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 28 }}>
          <div
            style={{
              width: 44,
              height: 44,
              background: "#F0A202",
              borderRadius: 12,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 22,
            }}
          >
            ✈
          </div>
          <div style={{ color: "#fff", fontSize: 28, fontWeight: 700 }}>NextLevel Hub</div>
        </div>
        <div style={{ color: "#fff", fontSize: 56, fontWeight: 700, lineHeight: 1.15, maxWidth: 900 }}>
          Board your next opportunity.
        </div>
        <div style={{ color: "rgba(255,255,255,0.65)", fontSize: 26, marginTop: 24, maxWidth: 800 }}>
          Scholarships · Jobs · Internships · Grants · Fellowships
        </div>
      </div>
    ),
    { ...size }
  );
}
