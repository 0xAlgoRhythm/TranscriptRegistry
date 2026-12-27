"use client"

import { useEffect } from "react"
import type { Hex } from "viem"
import { pokeIndexer } from "@/lib/api"

/**
 * Once a transaction is confirmed successfully, asks the backend to index it (see `pokeIndexer`).
 * wagmi's `useWaitForTransactionReceipt` reports `isSuccess` only for receipts with status "success".
 */
export function useIndexAfterTx(hash: Hex | undefined, isSuccess: boolean): void {
  useEffect(() => {
    if (isSuccess && hash) pokeIndexer(hash)
  }, [hash, isSuccess])
}
