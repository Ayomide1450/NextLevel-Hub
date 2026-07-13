// Ambient module declarations for packages that don't ship their own
// TypeScript types (or whose types aren't being picked up in this build
// setup). Without this, `next build`'s type-checking step fails even though
// the code runs fine — `npm run dev` doesn't run this same strict check,
// which is why this only surfaces on a production build (e.g. Vercel).
declare module "pdf-parse";
declare module "mammoth";
