"use client"

/**
 * Student-controlled sharing. Replaces v1's on-chain grantAccess: consent is recorded off-chain (no gas, no
 * verifier addresses published on a public ledger) and can be revoked instantly. Each link carries a random
 * token that the verification portal checks; the on-chain record still decides whether the transcript is valid.
 */
import { useCallback, useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { GlowCard } from "@/components/ui/glow-card"
import { API_URL } from "@/lib/api"
import { Link2, Trash2, Copy, Check } from "lucide-react"

interface ShareRow { id: number; requesterName: string; requesterOrg: string; status: string; expiresAt: string | null; createdAt: string }

async function fetchShareRows(recordId: string): Promise<ShareRow[] | null> {
  const r = await fetch(`${API_URL}/api/access/share/${recordId}`)
  return r.ok ? r.json() : null
}

export function ShareLinks({ recordId }: { recordId: string }) {
  const [rows, setRows] = useState<ShareRow[]>([])
  const [name, setName] = useState("")
  const [org, setOrg] = useState("")
  const [days, setDays] = useState(30)
  const [link, setLink] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  const load = useCallback(async () => {
    const data = await fetchShareRows(recordId)
    if (data) setRows(data)
  }, [recordId])
  useEffect(() => {
    const loadInitial = async () => {
      const data = await fetchShareRows(recordId)
      if (data) setRows(data)
    }
    loadInitial()
  }, [recordId])

  async function create() {
    setBusy(true); setError(""); setLink("")
    try {
      const r = await fetch(`${API_URL}/api/access/share`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recordId, recipientName: name || "Shared link", recipientOrg: org || "-", days }),
      })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || "Could not create link")
      setLink(d.url); setName(""); setOrg(""); load()
    } catch (e) { setError(e instanceof Error ? e.message : "Could not create link") } finally { setBusy(false) }
  }

  async function revoke(id: number) {
    await fetch(`${API_URL}/api/access/share/${id}`, { method: "DELETE" })
    load()
  }

  const active = rows.filter((r) => r.status === "approved" && (!r.expiresAt || new Date(r.expiresAt) > new Date()))

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
      <GlowCard className="p-6 space-y-4">
        <div className="space-y-1">
          <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-foreground">Share with a verifier</h4>
          <p className="text-[10px] text-muted-foreground">Creates a private link that shows your full transcript details until it expires or you revoke it. No blockchain transaction is needed.</p>
        </div>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Recipient (e.g. HR officer)" className="w-full rounded-lg border border-border/60 bg-card py-2.5 px-4 text-sm focus:border-ca-accent focus:outline-none" />
        <input value={org} onChange={(e) => setOrg(e.target.value)} placeholder="Organisation" className="w-full rounded-lg border border-border/60 bg-card py-2.5 px-4 text-sm focus:border-ca-accent focus:outline-none" />
        <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="w-full rounded-lg border border-border/60 bg-card py-2.5 px-4 text-sm">
          {[1, 7, 30, 90, 365].map((d) => <option key={d} value={d}>{d} day{d > 1 ? "s" : ""}</option>)}
        </select>
        <Button onClick={create} disabled={busy} className="w-full bg-ca-accent text-white font-mono text-xs py-3.5 flex items-center justify-center gap-1.5">
          <Link2 className="h-4 w-4" />CREATE SHARE LINK
        </Button>
        {error && <p className="text-xs text-ca-danger">{error}</p>}
        {link && (
          <div className="rounded border border-ca-success/30 bg-ca-success/10 p-3 space-y-2">
            <p className="text-[10px] font-mono break-all text-foreground">{link}</p>
            <button onClick={() => { navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1500) }} className="text-[10px] font-mono inline-flex items-center gap-1 text-ca-success">
              {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}{copied ? "COPIED" : "COPY LINK"}
            </button>
          </div>
        )}
      </GlowCard>
      <GlowCard className="p-6 space-y-4">
        <div className="space-y-1">
          <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-foreground">Active links ({active.length})</h4>
          <p className="text-[10px] text-muted-foreground">Revoking a link takes effect immediately.</p>
        </div>
        {active.length === 0 && <p className="text-xs text-muted-foreground">No active links.</p>}
        {active.map((r) => (
          <div key={r.id} className="flex items-center justify-between gap-2 border-b border-border/30 pb-2">
            <div className="text-xs">
              <p className="font-mono text-foreground">{r.requesterName} · {r.requesterOrg}</p>
              <p className="text-[10px] text-muted-foreground">expires {r.expiresAt ? new Date(r.expiresAt).toLocaleDateString() : "never"}</p>
            </div>
            <button onClick={() => revoke(r.id)} className="text-ca-danger text-[10px] font-mono inline-flex items-center gap-1"><Trash2 className="h-3 w-3" />REVOKE</button>
          </div>
        ))}
      </GlowCard>
    </div>
  )
}
