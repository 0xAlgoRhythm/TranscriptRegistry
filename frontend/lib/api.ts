// In production, NEXT_PUBLIC_API_URL is intentionally empty ("").
// All /api/* requests are relative and get proxied to BACKEND_URL by the Next.js rewrite (next.config.ts).
// In local dev, falls back to localhost:3001.
export const API_URL =
  process.env.NEXT_PUBLIC_API_URL !== undefined
    ? process.env.NEXT_PUBLIC_API_URL
    : ""

/** True for requests addressed to the BTCVS backend (absolute API_URL, same-origin /api, or local dev port). */
export function isBackendUrl(url: string): boolean {
  try {
    const u = new URL(url, typeof window !== "undefined" ? window.location.origin : "http://localhost")
    if (!u.pathname.startsWith("/api/") && u.pathname !== "/api") return false
    const apiOrigin = API_URL ? new URL(API_URL, "http://localhost").origin : null
    const sameOrigin = typeof window !== "undefined" && u.origin === window.location.origin
    return sameOrigin || u.origin === apiOrigin || u.origin === "http://localhost:3001"
  } catch {
    return false
  }
}

// The backend indexes blocks only after INDEXER_CONFIRMATIONS (default 3) confirmations, so a single poke right
// after the receipt is usually too early: poke a few times, covering ~2 s (Base) to ~12 s (Ethereum) block times.
const INDEXER_POKE_DELAYS_MS = [5_000, 30_000, 75_000]
const pokedTxs = new Set<string>()

/**
 * Asks the backend to index new blocks after a confirmed transaction, so its database reflects the change without
 * waiting for the scheduled sync. Fire-and-forget; runs at most once per transaction hash.
 */
export function pokeIndexer(txHash: string): void {
  if (pokedTxs.has(txHash)) return
  pokedTxs.add(txHash)
  for (const delay of INDEXER_POKE_DELAYS_MS) {
    setTimeout(() => {
      fetch(`${API_URL}/api/indexer/poke`, { method: "POST" }).catch((err) => console.warn("[indexer] poke failed:", err))
    }, delay)
  }
}

export async function fetchPlatformStats() {
  const res = await fetch(`${API_URL}/api/stats/platform`)
  if (!res.ok) throw new Error("Failed to fetch platform stats")
  return res.json()
}

export async function fetchUniversities() {
  const res = await fetch(`${API_URL}/api/universities`)
  if (!res.ok) throw new Error("Failed to fetch universities")
  return res.json()
}

export async function fetchUniversityByAddress(address: string) {
  const res = await fetch(`${API_URL}/api/universities/by-address/${address}`)
  if (!res.ok) throw new Error("Failed to fetch university details")
  return res.json()
}

export async function fetchTranscriptsByStudent(wallet: string) {
  const res = await fetch(`${API_URL}/api/transcripts/by-student/${wallet}`)
  if (!res.ok) throw new Error("Failed to fetch student transcripts")
  return res.json()
}

export async function fetchTranscriptsByRegistrar(registrarAddress: string) {
  const res = await fetch(`${API_URL}/api/transcripts/by-registrar/${registrarAddress}`)
  if (!res.ok) throw new Error("Failed to fetch registrar transcripts")
  return res.json()
}

/**
 * Uploads transcript metadata. The backend encrypts it before pinning and returns the holder commitment
 * to register on-chain. Authentication is added by AuthFetchBridge.
 */
export async function uploadToIPFS(body: {
  fileHash: string
  studentAddress: string
  registryAddress: string
  tempRecordId?: string
  major?: string
  level?: string
  gradYear?: string
  gpa?: string
  courses?: unknown[]
}): Promise<{ cid: string; fileHash: string; holderCommitment: `0x${string}`; reference: string; recordId: `0x${string}` }> {
  const res = await fetch(`${API_URL}/api/ipfs/upload`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error || "Failed to upload metadata")
  return data
}
