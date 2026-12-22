"use client"

/**
 * Verification result shown to employers and admissions officers, and an independent check that hashes the PDF
 * in the browser and reads the registry contract directly (no trust in the BTCVS server).
 */
import { useState } from "react"
import type { Address } from "viem"
import { useFileHash } from "@/hooks/use-file-hash"
import { useVerifyDocument, STATUS_NAMES } from "@/hooks/use-transcript-registry"
import { CheckCircle2, AlertTriangle, FileSearch } from "lucide-react"

const MESSAGES: Record<string, string> = {
  VERIFIED: "Verified on the blockchain: this record is registered and active.",
  REVOKED: "This transcript has been REVOKED by the issuing institution.",
  SUPERSEDED: "This transcript has been replaced by a corrected version. Ask the holder for the current one.",
  NOT_FOUND_ON_CHAIN: "No matching record exists on the blockchain.",
  INTEGRITY_MISMATCH: "The platform's records do not match the blockchain. Do not rely on this result.",
  CHAIN_UNAVAILABLE: "The blockchain could not be reached, so this credential cannot be confirmed right now.",
}

export function VerdictBanner({ verified, verdict }: { verified?: boolean; verdict?: string }) {
  if (!verdict) return null
  const ok = verified === true
  return (
    <div className={`rounded-lg border p-4 flex gap-3 items-start font-mono text-xs ${ok ? "border-ca-success/40 bg-ca-success/10 text-ca-success" : "border-ca-danger/40 bg-ca-danger/10 text-ca-danger"}`}>
      {ok ? <CheckCircle2 className="h-5 w-5 shrink-0" /> : <AlertTriangle className="h-5 w-5 shrink-0" />}
      <div>
        <p className="font-bold uppercase">{verdict.replace(/_/g, " ")}</p>
        <p className="text-[11px] leading-relaxed">{MESSAGES[verdict] ?? verdict}</p>
      </div>
    </div>
  )
}

export function DocumentCheck({ registry, expectedRecordId }: { registry: Address; expectedRecordId?: string }) {
  const { hash, isCalculating, calculateHash } = useFileHash()
  const [name, setName] = useState("")
  const { data, isLoading } = useVerifyDocument(registry, hash ?? undefined)
  let result: { ok: boolean; text: string } | null = null
  if (data) {
    const [id, rec] = data
    const status = STATUS_NAMES[rec.status] ?? "None"
    if (status === "None") result = { ok: false, text: "This file is not registered. It is not an original, or it has been altered." }
    else if (expectedRecordId && /^0x[0-9a-f]{64}$/i.test(expectedRecordId) && id.toLowerCase() !== expectedRecordId.toLowerCase()) result = { ok: false, text: "This file is registered, but under a different record than the one shown." }
    else if (status === "Active") result = { ok: true, text: `Authentic. This exact file was registered on ${new Date(Number(rec.issuedAt) * 1000).toLocaleDateString()} and is active.` }
    else result = { ok: false, text: `This file was registered but its status is ${status.toUpperCase()}.` }
  }
  return (
    <div className="rounded-lg border border-border/40 bg-card/40 p-5 space-y-3">
      <div className="flex items-center gap-2">
        <FileSearch className="h-4 w-4 text-ca-accent" />
        <h4 className="text-xs font-mono font-bold uppercase tracking-wider">Check the PDF you received</h4>
      </div>
      <p className="text-[10px] text-muted-foreground">Your browser computes the file&apos;s SHA-256 fingerprint and asks the blockchain directly. The file never leaves your device.</p>
      <input type="file" accept="application/pdf" onChange={(e) => { const f = e.target.files?.[0]; if (f) { setName(f.name); calculateHash(f) } }} className="text-xs" />
      {(isCalculating || isLoading) && <p className="text-xs font-mono text-ca-accent animate-pulse">Checking {name}…</p>}
      {result && <p className={`text-xs font-mono ${result.ok ? "text-ca-success" : "text-ca-danger"}`}>{result.text}</p>}
    </div>
  )
}
