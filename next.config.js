/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    remotePatterns: [{ protocol: "https", hostname: "**.supabase.co" }],
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // Prevents this site from being embedded in an iframe elsewhere —
          // blocks clickjacking attacks.
          { key: "X-Frame-Options", value: "DENY" },
          // Stops browsers from guessing content types, which can be abused
          // to execute a file as something it isn't (e.g. a script).
          { key: "X-Content-Type-Options", value: "nosniff" },
          // Limits how much referrer info leaks to other sites when a user
          // clicks a link away from this one.
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // Blocks access to sensitive browser APIs this site never uses.
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          // Forces HTTPS for a year, including subdomains — only meaningful
          // once actually served over HTTPS (Vercel does this by default).
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
        ],
      },
    ];
  },
};
module.exports = nextConfig;
