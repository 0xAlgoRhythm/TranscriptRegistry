/**
 * Production configuration guard. Settings that would make the API fail open (or fail only on first use)
 * are rejected at startup instead. Pure and dependency-free so it can be unit-tested without a build.
 */

const HEX_32_BYTES = /^[0-9a-fA-F]{64}$/
const ADDRESS = /^0x[0-9a-fA-F]{40}$/
const MIN_PEPPER_LENGTH = 32
const MIN_SYNC_SECRET_LENGTH = 32

type Env = Record<string, string | undefined>

/** Returns every problem with a production configuration; an empty list means it is acceptable. */
export function productionConfigErrors(env: Env): string[] {
  const errors: string[] = []
  const has = (name: string) => (env[name] ?? "").trim() !== ""

  if (env.AUTH_DEV_MODE === "true") errors.push("AUTH_DEV_MODE must not be true")
  if (!HEX_32_BYTES.test(env.METADATA_MASTER_KEY ?? "")) errors.push("METADATA_MASTER_KEY must be 64 hex characters")
  if ((env.OTP_PEPPER ?? "").length < MIN_PEPPER_LENGTH) {
    errors.push(`OTP_PEPPER must be at least ${MIN_PEPPER_LENGTH} characters`)
  }
  if (!has("PRIVY_APP_ID")) errors.push("PRIVY_APP_ID must be set")
  if (!has("DATABASE_URL")) errors.push("DATABASE_URL must be set")
  if (!ADDRESS.test(env.FACTORY_ADDRESS ?? "")) errors.push("FACTORY_ADDRESS must be a 0x-prefixed 20-byte address")
  // On Vercel there is no background indexer loop: an external scheduler calls POST /api/indexer/sync with this secret.
  if (env.VERCEL && (env.INDEXER_SYNC_SECRET ?? "").length < MIN_SYNC_SECRET_LENGTH) {
    errors.push(`INDEXER_SYNC_SECRET must be at least ${MIN_SYNC_SECRET_LENGTH} characters on Vercel`)
  }

  const origins = (env.CORS_ORIGINS || env.FRONTEND_URL || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
  if (origins.length === 0) errors.push("CORS_ORIGINS (or FRONTEND_URL) must be set")
  for (const origin of origins) {
    if (!origin.startsWith("https://")) errors.push(`CORS origin ${origin} must use https://`)
  }

  return errors
}

/** Throws with all problems listed when NODE_ENV=production and the configuration is unsafe. */
export function assertProductionConfig(env: Env): void {
  if (env.NODE_ENV !== "production") return
  const errors = productionConfigErrors(env)
  if (errors.length > 0) {
    throw new Error(`Refusing to start with an unsafe production configuration:\n- ${errors.join("\n- ")}`)
  }
}
