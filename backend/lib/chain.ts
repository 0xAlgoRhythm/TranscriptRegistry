/**
 * Chain configuration shared by the API and the indexer.
 * The network is chosen by CHAIN_ID (default 84532 = Base Sepolia). One contract set (BTCVS v2) is supported.
 */
import "./env.js"
import { createPublicClient, http, parseAbi, keccak256, encodeAbiParameters, type Address, type Hex, type Chain } from "viem"
import { baseSepolia, base, sepolia, foundry } from "viem/chains"

const CHAINS: Record<number, Chain> = { [baseSepolia.id]: baseSepolia, [base.id]: base, [sepolia.id]: sepolia }
// Local Anvil chain, for tests only
if (process.env.NODE_ENV !== "production") CHAINS[foundry.id] = foundry

export const CHAIN_ID = Number(process.env.CHAIN_ID || baseSepolia.id)
export const CHAIN: Chain = CHAINS[CHAIN_ID]
if (!CHAIN) throw new Error(`Unsupported CHAIN_ID ${CHAIN_ID}. Use 84532 (Base Sepolia), 8453 (Base) or 11155111 (Sepolia).`)

export const RPC_URL = process.env.RPC_URL || CHAIN.rpcUrls.default.http[0]
export const FACTORY_ADDRESS = (process.env.FACTORY_ADDRESS || "") as Address
export const START_BLOCK = BigInt(process.env.START_BLOCK || "0")

export const publicClient = createPublicClient({ chain: CHAIN, transport: http(RPC_URL) })

export const registryAbi = parseAbi([
  "struct Record { bytes32 holderCommitment; bytes32 cidHash; uint64 issuedAt; uint64 revokedAt; uint8 status; bytes32 supersededBy; }",
  "function getRecord(bytes32 recordId) view returns (Record)",
  "function verifyDocument(bytes32 fileHash) view returns (bytes32 recordId, Record record)",
  "function computeRecordId(bytes32 fileHash) view returns (bytes32)",
  "function hasRole(bytes32 role, address account) view returns (bool)",
  "function universityName() view returns (string)",
  "event TranscriptRegistered(bytes32 indexed recordId, bytes32 indexed fileHash, bytes32 holderCommitment, string metadataCID, address indexed registrar)",
  "event TranscriptRevoked(bytes32 indexed recordId, string reason, address indexed registrar)",
  "event TranscriptSuperseded(bytes32 indexed oldRecordId, bytes32 indexed newRecordId, string reason)",
  "event BatchAnchored(bytes32 indexed root, uint32 leafCount, string manifestCID, address indexed registrar)",
  "event RoleGranted(bytes32 indexed role, address indexed account, address indexed sender)",
  "event RoleRevoked(bytes32 indexed role, address indexed account, address indexed sender)",
])

export const factoryAbi = parseAbi([
  "function owner() view returns (address)",
  "event UniversityDeployed(uint256 indexed universityId, address indexed proxyAddress, string universityName, address indexed registrar, address universityAdmin, uint256 timestamp)",
  "event UniversityStatusChanged(uint256 indexed universityId, bool isActive, string reason)",
])

export const REGISTRAR_ROLE = keccak256(new TextEncoder().encode("REGISTRAR_ROLE")) as Hex
export const STATUS = ["None", "Active", "Revoked", "Superseded"] as const
export type StatusName = (typeof STATUS)[number]

/** recordId = keccak256(abi.encode(registry, fileHash)), exactly as the contract computes it. */
export function computeRecordId(registry: Address, fileHash: Hex): Hex {
  return keccak256(encodeAbiParameters([{ type: "address" }, { type: "bytes32" }], [registry, fileHash]))
}

/** holderCommitment = keccak256(abi.encode(holder, salt)). */
export function holderCommitment(holder: Address, salt: Hex): Hex {
  return keccak256(encodeAbiParameters([{ type: "address" }, { type: "bytes32" }], [holder, salt]))
}

export const isBytes32 = (v: unknown): v is Hex => typeof v === "string" && /^0x[0-9a-fA-F]{64}$/.test(v)

/**
 * Reads the authoritative state of a record from the chain. Returns null if the chain cannot be reached,
 * so callers can refuse to report "verified" instead of silently trusting the database.
 */
export async function readRecordOnChain(registry: Address, recordId: Hex) {
  try {
    const r = await publicClient.readContract({ address: registry, abi: registryAbi, functionName: "getRecord", args: [recordId] })
    return {
      status: STATUS[Number(r.status)] ?? "None",
      holderCommitment: r.holderCommitment,
      cidHash: r.cidHash,
      issuedAt: Number(r.issuedAt),
      revokedAt: Number(r.revokedAt),
      supersededBy: r.supersededBy,
    }
  } catch (e) {
    console.error("[CHAIN] readRecordOnChain failed:", (e as Error).message)
    return null
  }
}
