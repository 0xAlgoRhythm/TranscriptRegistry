"use client"

/**
 * Attaches the user's Privy identity token (and active wallet) to every request sent to the BTCVS backend.
 * The backend verifies the token's signature and takes the user's wallet and email from it, so no page has to
 * pass identities in request bodies. Requires "identity tokens" to be enabled for the app in the Privy dashboard.
 */
import { useEffect, useLayoutEffect, useRef } from "react"
import { getIdentityToken, usePrivy } from "@privy-io/react-auth"
import { useAccount } from "wagmi"
import { isBackendUrl } from "@/lib/api"

let installed = false

export function AuthFetchBridge() {
  const { authenticated } = usePrivy()
  const { address } = useAccount()
  const wallet = useRef<string | undefined>(undefined)
  const authed = useRef(false)
  useLayoutEffect(() => {
    wallet.current = address
    authed.current = authenticated
  }, [address, authenticated])

  useEffect(() => {
    if (installed || typeof window === "undefined") return
    installed = true
    const original = window.fetch.bind(window)
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url
      if (!isBackendUrl(url) || !authed.current) return original(input, init)
      const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
      if (!headers.has("authorization")) {
        const token = await getIdentityToken().catch(() => null)
        if (token) headers.set("authorization", `Bearer ${token}`)
      }
      if (wallet.current) headers.set("x-wallet-address", wallet.current)
      return original(input, { ...init, headers })
    }
  }, [])

  return null
}
