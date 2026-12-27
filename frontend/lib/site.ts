/**
 * Public base URL of this deployment (no trailing slash), used for SEO metadata, the sitemap and robots.txt.
 * Set NEXT_PUBLIC_SITE_URL per deployment (v1 and v2 differ). Falls back to the Vercel production URL, then localhost.
 */
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000")
).replace(/\/+$/, "")
