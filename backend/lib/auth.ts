/**
 * Authentication and authorisation for the BTCVS API.
 *
 * Authentication: every protected request carries a Privy *identity token* (Authorization: Bearer <token>).
 * The token is a JWT signed by Privy (ES256) whose claims include the user's linked accounts, so the
 * backend learns the user's verified email and wallet addresses without trusting anything the client sends.
 * If the client names a wallet (X-Wallet-Address), it must be one of the token's linked wallets.
 *
 * Authorisation: every route in index.ts is listed in ROUTE_POLICIES. `assertEveryRouteHasPolicy` runs at
 * start-up and refuses to start the server if a route has no policy, so a new endpoint cannot be exposed by
 * accident. Roles:
 *   admin     - PLATFORM_ADMINS env list, or the on-chain owner of the factory
 *   registrar - holds REGISTRAR_ROLE on at least one registry (DB mirror of on-chain roles, see indexer)
 *   student   - wallet bound to a student record
 *   cron      - a scheduler presenting INDEXER_SYNC_SECRET (Authorization: Bearer <secret>); no user identity
 *
 * Development: AUTH_DEV_MODE=true (refused when NODE_ENV=production) accepts X-Dev-Wallet / X-Dev-Email headers.
 */
import "./env.js"
import { createHash, timingSafeEqual } from "node:crypto"
import type { Context, Next, Hono } from "hono"
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose"
import { getAddress, isAddress, type Address } from "viem"
import { eq, or, sql } from "drizzle-orm"
import { db } from "../db/connection.js"
import { universities, registryRegistrars, students } from "../db/schema.js"
import { publicClient, factoryAbi, FACTORY_ADDRESS } from "./chain.js"

export interface AuthUser {
  wallet: Address
  wallets: Address[]
  email: string | null
  privyId: string
  isAdmin: boolean
  registrarOf: { universityId: number; registry: string }[]
}

const PRIVY_APP_ID = process.env.PRIVY_APP_ID || ""
const DEV_MODE = process.env.AUTH_DEV_MODE === "true"
if (DEV_MODE && process.env.NODE_ENV === "production") {
  throw new Error("AUTH_DEV_MODE=true is not allowed when NODE_ENV=production")
}
if (DEV_MODE) console.warn("⚠️  [AUTH] AUTH_DEV_MODE is ON. X-Dev-Wallet headers are trusted. Never use this in production.")
if (!PRIVY_APP_ID && !DEV_MODE) console.warn("⚠️  [AUTH] PRIVY_APP_ID not set: every protected route will answer 503 until it is.")

// Privy publishes the app's ES256 verification keys as a JWKS. Override with PRIVY_JWKS_URL if Privy changes the path.
const JWKS_URL = process.env.PRIVY_JWKS_URL || `https://auth.privy.io/api/v1/apps/${PRIVY_APP_ID}/jwks.json`
const jwks = PRIVY_APP_ID ? createRemoteJWKSet(new URL(JWKS_URL)) : null

// ─── identity ────────────────────────────────────────────────────────────────

interface LinkedAccount { type: string; address?: string; chain_type?: string; wallet_client_type?: string }

function parseLinkedAccounts(payload: JWTPayload): LinkedAccount[] {
  const raw = (payload as any).linked_accounts
  if (!raw) return []
  try {
    return typeof raw === "string" ? JSON.parse(raw) : raw
  } catch {
    return []
  }
}

async function identify(c: Context): Promise<Omit<AuthUser, "isAdmin" | "registrarOf"> | null> {
  if (DEV_MODE) {
    const w = c.req.header("x-dev-wallet")
    if (w && isAddress(w)) {
      return { wallet: getAddress(w), wallets: [getAddress(w)], email: c.req.header("x-dev-email")?.toLowerCase() || null, privyId: "dev" }
    }
  }
  const h = c.req.header("authorization") || ""
  if (!h.startsWith("Bearer ") || !jwks) return null
  try {
    const { payload } = await jwtVerify(h.slice(7), jwks, { issuer: "privy.io", audience: PRIVY_APP_ID, algorithms: ["ES256"] })
    const accounts = parseLinkedAccounts(payload)
    const wallets = accounts
      .filter((a) => a.type === "wallet" && a.chain_type !== "solana" && a.address && isAddress(a.address))
      .sort((a, b) => Number(b.wallet_client_type === "privy") - Number(a.wallet_client_type === "privy"))
      .map((a) => getAddress(a.address!))
    const email = accounts.find((a) => a.type === "email")?.address?.toLowerCase() || null
    const requested = c.req.header("x-wallet-address")
    let wallet = wallets[0]
    if (requested && isAddress(requested)) {
      const r = getAddress(requested)
      if (!wallets.includes(r)) return null // client claims a wallet the token does not contain
      wallet = r
    }
    if (!wallet) return null
    return { wallet, wallets, email, privyId: String(payload.sub) }
  } catch {
    return null
  }
}

// ─── roles (cached) ──────────────────────────────────────────────────────────

let ownerCache: { at: number; owner: string | null } = { at: 0, owner: null }
async function factoryOwner(): Promise<string | null> {
  if (!FACTORY_ADDRESS) return null
  if (Date.now() - ownerCache.at < 5 * 60_000) return ownerCache.owner
  try {
    const owner = await publicClient.readContract({ address: FACTORY_ADDRESS, abi: factoryAbi, functionName: "owner" })
    ownerCache = { at: Date.now(), owner: owner.toLowerCase() }
  } catch {
    ownerCache = { at: Date.now() - 4 * 60_000, owner: ownerCache.owner } // retry in ~1 min
  }
  return ownerCache.owner
}

const ADMINS = (process.env.PLATFORM_ADMINS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)

async function resolveRoles(wallet: Address) {
  const w = wallet.toLowerCase()
  const isAdmin = ADMINS.includes(w) || (await factoryOwner()) === w
  const rows = await db
    .select({ universityId: universities.universityId, registry: universities.contractAddr })
    .from(universities)
    .leftJoin(registryRegistrars, eq(registryRegistrars.registryAddr, universities.contractAddr))
    .where(or(eq(universities.registrar, w), sql`(${registryRegistrars.account} = ${w} AND ${registryRegistrars.active} = true)`))
  const seen = new Set<number>()
  const registrarOf = rows.filter((r) => (seen.has(r.universityId) ? false : (seen.add(r.universityId), true)))
  return { isAdmin, registrarOf }
}

// ─── middleware ──────────────────────────────────────────────────────────────

/** Attaches c.get("user") when a valid identity is presented; never rejects. */
export async function authenticate(c: Context, next: Next) {
  const id = await identify(c)
  if (id) c.set("user", { ...id, ...(await resolveRoles(id.wallet)) } satisfies AuthUser)
  await next()
}

export const currentUser = (c: Context): AuthUser | undefined => c.get("user")

export function isRegistrarForUniversity(user: AuthUser | undefined, universityId: number | null | undefined) {
  return !!user && (user.isAdmin || user.registrarOf.some((r) => r.universityId === universityId))
}

export function isRegistrarForRegistry(user: AuthUser | undefined, registry: string | null | undefined) {
  return !!user && !!registry && (user.isAdmin || user.registrarOf.some((r) => r.registry === registry.toLowerCase()))
}

export type Policy =
  | "public"
  | "cron" // machine-to-machine: Authorization: Bearer <INDEXER_SYNC_SECRET>
  | "auth"
  | "registrar"
  | "admin"
  | { self: string } // path param must be the caller's wallet (admins allowed)
  | { selfOrRegistrar: string } // caller's wallet, a registrar, or admin
  | { selfEmail: string } // path param must be the caller's verified email
  | { registrarSelf: string } // path param must be the caller's wallet AND caller is a registrar
  | { registryRegistrar: string } // path param is a registry the caller is registrar of

const unauthorized = (c: Context) =>
  !PRIVY_APP_ID && !DEV_MODE
    ? c.json({ error: "Authentication is not configured on this server (PRIVY_APP_ID missing)" }, 503)
    : c.json({ error: "Authentication required" }, 401)

const SYNC_SECRET = process.env.INDEXER_SYNC_SECRET || ""
const sha256 = (v: string) => createHash("sha256").update(v).digest()

/** Constant-time check of the scheduler's bearer secret. Fails closed when no secret is configured. */
function isCronCaller(c: Context): boolean {
  if (!SYNC_SECRET) return false
  const h = c.req.header("authorization") || ""
  return h.startsWith("Bearer ") && timingSafeEqual(sha256(h.slice(7)), sha256(SYNC_SECRET))
}

export function enforce(policy: Policy) {
  return async (c: Context, next: Next) => {
    if (policy === "public") return next()
    if (policy === "cron") {
      if (!SYNC_SECRET) return c.json({ error: "INDEXER_SYNC_SECRET is not configured on this server" }, 503)
      return isCronCaller(c) ? next() : c.json({ error: "Unauthorized" }, 401)
    }
    const u = currentUser(c)
    if (!u) return unauthorized(c)
    const p = (name: string) => decodeURIComponent(c.req.param(name) || "").toLowerCase()
    const ok =
      policy === "auth" ||
      (policy === "admin" && u.isAdmin) ||
      (policy === "registrar" && (u.isAdmin || u.registrarOf.length > 0)) ||
      (typeof policy === "object" && "self" in policy && (u.isAdmin || p(policy.self) === u.wallet.toLowerCase())) ||
      (typeof policy === "object" && "selfOrRegistrar" in policy &&
        (u.isAdmin || u.registrarOf.length > 0 || p(policy.selfOrRegistrar) === u.wallet.toLowerCase())) ||
      (typeof policy === "object" && "selfEmail" in policy && (u.isAdmin || (!!u.email && p(policy.selfEmail) === u.email))) ||
      (typeof policy === "object" && "registrarSelf" in policy &&
        (u.isAdmin || (u.registrarOf.length > 0 && p(policy.registrarSelf) === u.wallet.toLowerCase()))) ||
      (typeof policy === "object" && "registryRegistrar" in policy && isRegistrarForRegistry(u, p(policy.registryRegistrar)))
    if (!ok) return c.json({ error: "Forbidden" }, 403)
    return next()
  }
}

// ─── rate limiting (in-memory, per instance) ─────────────────────────────────

const buckets = new Map<string, number[]>()
export function rateLimit(name: string, max: number, windowMs: number, keyOf?: (c: Context) => string) {
  return async (c: Context, next: Next) => {
    const ip = c.req.header("x-forwarded-for")?.split(",")[0].trim() || c.req.header("x-real-ip") || "local"
    const key = `${name}:${keyOf ? keyOf(c) : ip}`
    const now = Date.now()
    const hits = (buckets.get(key) || []).filter((t) => now - t < windowMs)
    if (hits.length >= max) {
      c.header("Retry-After", String(Math.ceil((windowMs - (now - hits[0])) / 1000)))
      return c.json({ error: "Too many requests. Please wait and try again." }, 429)
    }
    hits.push(now)
    buckets.set(key, hits)
    await next()
  }
}
setInterval(() => {
  const now = Date.now()
  for (const [k, v] of buckets) if (v.every((t) => now - t > 60 * 60_000)) buckets.delete(k)
}, 10 * 60_000).unref()

// ─── route policy table ──────────────────────────────────────────────────────

type Method = "GET" | "POST" | "PUT" | "DELETE"
type Entry = [Method, string, Policy, ...((c: Context, n: Next) => Promise<unknown>)[]]

const strict = rateLimit("strict", 10, 15 * 60_000)
const signup = rateLimit("signup", 20, 60 * 60_000)

export const ROUTE_POLICIES: Entry[] = [
  ["GET", "/", "public"],
  ["GET", "/api", "public"],
  ["GET", "/api/me", "auth"],
  // indexer (serverless: there is no background loop, so the chain is synced on request)
  ["POST", "/api/indexer/sync", "cron"],
  ["POST", "/api/indexer/poke", "public", rateLimit("indexer-poke", 12, 60_000)],
  // platform administration
  ["GET", "/api/audit-logs", "admin"],
  ["POST", "/api/audit-logs", "auth"],
  ["GET", "/api/logs", "admin"],
  ["POST", "/api/test-email", "admin"],
  ["POST", "/api/universities/register-email", "admin"],
  ["GET", "/api/governance/requests", "admin"],
  ["POST", "/api/governance/requests", "registrar"],
  ["POST", "/api/governance/requests/:id/approve", "admin"],
  ["POST", "/api/governance/requests/:id/reject", "admin"],
  ["GET", "/api/institutions/pending", "admin"],
  ["PUT", "/api/institutions/:id/approve", "admin"],
  ["PUT", "/api/institutions/:id/reject", "admin"],
  // public directory and verification
  ["GET", "/api/stats/platform", "public"],
  ["GET", "/api/universities", "public"],
  ["GET", "/api/universities/:id", "public"],
  ["GET", "/api/universities/by-address/:addr", "public"],
  ["GET", "/api/universities/check-registrar/:addr", "public"],
  ["GET", "/api/registrar/settings/:registrarAddr", "public"],
  ["GET", "/api/transcripts/:recordId", "public"],
  ["GET", "/api/public/verify", "public", rateLimit("verify", 120, 60_000)],
  ["POST", "/api/public/request-access", "public", rateLimit("access", 10, 60 * 60_000)],
  ["POST", "/api/contact", "public", rateLimit("contact", 5, 10 * 60_000)],
  ["GET", "/api/public/access-requests/approve", "public", strict],
  ["GET", "/api/public/access-requests/reject", "public", strict],
  ["GET", "/api/students/approve-via-token", "public", strict],
  ["GET", "/api/students/reject-via-token", "public", strict],
  ["POST", "/api/students/cohort-signup", "auth", signup],
  // students
  ["POST", "/api/students", "auth", signup],
  ["GET", "/api/students/profile/:walletAddress", { selfOrRegistrar: "walletAddress" }],
  ["GET", "/api/students/profile/by-email/:email", { selfEmail: "email" }],
  ["PUT", "/api/students/:id/self-bind-wallet", "auth", strict],
  ["GET", "/api/transcripts/by-student/:wallet", { selfOrRegistrar: "wallet" }],
  ["POST", "/api/transcripts/request", "auth"],
  ["GET", "/api/student/institution-requests/:email", { selfEmail: "email" }],
  ["PUT", "/api/student/institution-requests/:id/approve", "auth"],
  ["PUT", "/api/student/institution-requests/:id/reject", "auth"],
  ["POST", "/api/access/share", "auth"],
  ["GET", "/api/access/share/:recordId", "auth"],
  ["DELETE", "/api/access/share/:id", "auth"],
  ["POST", "/api/public/email-transcript", "auth", strict],
  // registrars
  ["POST", "/api/registrar/settings", "registrar"],
  ["GET", "/api/registrar/requests/:registrarAddress", { registrarSelf: "registrarAddress" }],
  ["PUT", "/api/registrar/requests/:requestId/complete", "registrar"],
  ["GET", "/api/registrar/students/:registrarAddress", { registrarSelf: "registrarAddress" }],
  ["GET", "/api/transcripts/by-registrar/:address", { registrarSelf: "address" }],
  ["GET", "/api/transcripts/by-registry/:addr", { registryRegistrar: "addr" }],
  ["POST", "/api/ipfs/upload", "registrar"],
  ["GET", "/api/ipfs/metadata/:cid", "auth"],
  ["GET", "/api/students/profile-by-id/:studentId", "registrar"],
  ["GET", "/api/students/search", "registrar"],
  ["PUT", "/api/students/:id/bind-wallet", "registrar"],
  ["PUT", "/api/students/:id", "registrar"],
  ["PUT", "/api/students/:walletAddress/status", "registrar"],
  ["POST", "/api/students/bulk", "registrar"],
  ["POST", "/api/cohort-codes", "registrar"],
  ["GET", "/api/cohort-codes/:registrarAddress", { registrarSelf: "registrarAddress" }],
  ["POST", "/api/registrar/otp/request", "registrar", rateLimit("otp-req", 3, 15 * 60_000)],
  ["POST", "/api/registrar/otp/verify-and-approve", "registrar", rateLimit("otp-verify", 5, 15 * 60_000)],
  ["POST", "/api/tokens/issue", "registrar"],
  ["GET", "/api/tokens", "registrar"],
  ["DELETE", "/api/tokens/:id", "registrar"],
  // institutions (employers / receiving universities)
  ["POST", "/api/institutions/register", "auth", signup],
  ["GET", "/api/institutions/profile/:wallet", { self: "wallet" }],
  ["POST", "/api/institutions/requests", "auth"],
  ["GET", "/api/institutions/requests/:wallet", { self: "wallet" }],
  ["PUT", "/api/institutions/update-profile", "auth"],
  // legacy on-chain access-grant mirror (read-only)
  ["GET", "/api/access/by-student/:studentHash", "registrar"],
  ["GET", "/api/access/:recordId/:verifier", "registrar"],
]

/** Must be called before any route is registered. */
export function applyPolicies(app: Hono<any>) {
  app.use("*", authenticate)
  for (const [method, path, policy, ...extra] of ROUTE_POLICIES) {
    ;(app as any).on(method, path, ...extra, enforce(policy))
  }
}

/** Must be called after all routes are registered. Throws if a route has no policy. */
export function assertEveryRouteHasPolicy(app: Hono<any>) {
  const covered = new Set(ROUTE_POLICIES.map(([m, p]) => `${m} ${p}`))
  const missing = app.routes
    .filter((r) => r.method !== "ALL" && !covered.has(`${r.method} ${r.path}`))
    .map((r) => `${r.method} ${r.path}`)
  const unique = [...new Set(missing)]
  if (unique.length) throw new Error(`Routes without an access policy (refusing to start):\n  ${unique.join("\n  ")}`)
}

export async function studentForUser(user: AuthUser | undefined) {
  if (!user) return undefined
  return db.query.students.findFirst({ where: eq(students.walletAddress, user.wallet.toLowerCase()) })
}
