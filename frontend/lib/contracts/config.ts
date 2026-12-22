import { type Address, type Chain } from "viem"
import { baseSepolia, base, sepolia, foundry } from "viem/chains"

/** Network selected by NEXT_PUBLIC_CHAIN_ID (default 84532 = Base Sepolia). Must match the backend's CHAIN_ID. */
const CHAINS: Record<number, Chain> = { [baseSepolia.id]: baseSepolia, [base.id]: base, [sepolia.id]: sepolia, [foundry.id]: foundry }
export const CHAIN: Chain = CHAINS[Number(process.env.NEXT_PUBLIC_CHAIN_ID || baseSepolia.id)] ?? baseSepolia

export const CONTRACT_ADDRESSES = {
  universityFactory: (process.env.NEXT_PUBLIC_REGISTRY_FACTORY_ADDRESS ??
    "") as Address,
} as const

export const TRANSCRIPT_STATUS = {
  0: "None",
  1: "Active",
  2: "Revoked",
  3: "Superseded",
} as const

export type TranscriptStatus = keyof typeof TRANSCRIPT_STATUS

export const DURATION_OPTIONS = [
  { label: "1 day", value: 86_400 },
  { label: "7 days", value: 604_800 },
  { label: "30 days", value: 2_592_000 },
  { label: "90 days", value: 7_776_000 },
  { label: "365 days", value: 31_536_000 },
] as const
