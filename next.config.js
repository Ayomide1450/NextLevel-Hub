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
          // Restricts what this page can load/connect to/embed — scoped
          // specifically to what's actually used: Turnstile CAPTCHA, Jitsi
          // video interviews, and this site's own API. 'unsafe-inline' on
          // scripts/styles is a pragmatic tradeoff — Next.js's own hydration
          // scripts need it, and a fully strict nonce-based CSP is a bigger,
          // riskier change to make blind. This still blocks the main threat
          // CSP exists for: a third-party script being injected and loaded
          // from somewhere this policy doesn't allow.
          {
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://challenges.cloudflare.com",
              "style-src 'self' 'unsafe-inline'",
              "img-src 'self' https: data:",
              "font-src 'self' data:",
              "connect-src 'self'",
              "frame-src https://meet.jit.si https://challenges.cloudflare.com",
              "object-src 'none'",
              "base-uri 'self'",
              "form-action 'self'",
            ].join("; "),
          },
          // Forces HTTPS for a year, including subdomains — only meaningful
          // once actually served over HTTPS (Vercel does this by default).
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
        ],
      },
    ];
  },
};
module.exports = nextConfig;
