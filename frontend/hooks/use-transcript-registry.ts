"use client"

/**
 * Hooks for the BTCVS v2 registry contract. On-chain records hold no personal data:
 *   recordId = keccak256(abi.encode(registry, sha256(pdf)))
 *   record   = { holderCommitment, cidHash, issuedAt, revokedAt, status, supersededBy }
 * Human-readable details (name, programme, CID) come from the backend, which only serves them to the holder,
 * the issuing registrar, or a verifier the holder has authorised.
 */
import { useReadContract, useWriteContract, useWaitForTransactionReceipt } from "wagmi"
import { useQuery } from "@tanstack/react-query"
import { isAddress, keccak256, encodeAbiParameters, type Address, type Hex } from "viem"
import { transcriptRegistryAbi, CHAIN } from "@/lib/contracts"
import { API_URL } from "@/lib/api"
import { useIndexAfterTx } from "@/hooks/use-index-after-tx"

export const REGISTRAR_ROLE = "0xedcc084d3dcd65a1f7f23c65c46722faca6953d28e43150a467cf43e5c309238" as const
export const STATUS_NAMES = ["None", "Active", "Revoked", "Superseded"] as const

export function computeRecordId(registry: Address, fileHash: Hex): Hex {
  return keccak256(encodeAbiParameters([{ type: "address" }, { type: "bytes32" }], [registry, fileHash]))
}

const ok = (a?: string) => !!a && isAddress(a)

/** [recordCount, batchCount] */
export function useRegistryStats(registryAddress: Address) {
  const records = useReadContract({ address: registryAddress, abi: transcriptRegistryAbi, functionName: "recordCount", chainId: CHAIN.id, query: { enabled: ok(registryAddress) } })
  const batches = useReadContract({ address: registryAddress, abi: transcriptRegistryAbi, functionName: "batchCount", chainId: CHAIN.id, query: { enabled: ok(registryAddress) } })
  return { ...records, data: records.data !== undefined ? ([records.data, batches.data ?? BigInt(0)] as const) : undefined }
}

export function useUniversityName(registryAddress: Address) {
  return useReadContract({ address: registryAddress, abi: transcriptRegistryAbi, functionName: "universityName", chainId: CHAIN.id, query: { enabled: ok(registryAddress) } })
}

export function useIsRegistrar(registryAddress: Address, account?: Address) {
  return useReadContract({
    address: registryAddress,
    abi: transcriptRegistryAbi,
    functionName: "hasRole",
    args: [REGISTRAR_ROLE, account as Address],
    chainId: CHAIN.id,
    query: { enabled: ok(registryAddress) && ok(account) },
  })
}

/** On-chain record by id (authoritative status). */
export function useRecord(registryAddress: Address, recordId: Hex) {
  return useReadContract({
    address: registryAddress,
    abi: transcriptRegistryAbi,
    functionName: "getRecord",
    args: [recordId],
    chainId: CHAIN.id,
    query: { enabled: ok(registryAddress) && /^0x[0-9a-fA-F]{64}$/.test(recordId || "") },
  })
}

/** Trust-minimised verification: the browser hashes the PDF and asks the chain directly. */
export function useVerifyDocument(registryAddress: Address, fileHash?: Hex) {
  return useReadContract({
    address: registryAddress,
    abi: transcriptRegistryAbi,
    functionName: "verifyDocument",
    args: [fileHash as Hex],
    chainId: CHAIN.id,
    query: { enabled: ok(registryAddress) && /^0x[0-9a-fA-F]{64}$/.test(fileHash || "") },
  })
}

/** A transcript row as returned by the backend `/api/transcripts` endpoints. */
export interface TranscriptRecord {
  recordId: string
  studentHash: string
  metadataCid: string
  fileHash: string
  issuer: string
  registryAddr: string
  issuedAt: string
  status: string
  supersededBy?: string | null
  txHash?: string
}

/** Index row for a record (CID, file hash, issuer, tx) from the backend. Public, contains no personal data. */
export function useTranscript(_registryAddress: Address, recordId: Hex) {
  return useQuery({
    queryKey: ["transcript", recordId],
    enabled: /^0x[0-9a-fA-F]{64}$/.test(recordId || ""),
    queryFn: async () => {
      const r = await fetch(`${API_URL}/api/transcripts/${recordId}`)
      if (!r.ok) throw new Error("Transcript not found")
      return r.json() as Promise<TranscriptRecord>
    },
  })
}

/** Transcripts held by a wallet (backend; only the holder or a registrar may ask). */
export function useStudentTranscripts(wallet?: Address) {
  return useQuery({
    queryKey: ["transcripts-by-holder", wallet],
    enabled: ok(wallet),
    queryFn: async () => {
      const r = await fetch(`${API_URL}/api/transcripts/by-student/${wallet}`)
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "Failed to load transcripts")
      return r.json() as Promise<TranscriptRecord[]>
    },
  })
}

function useTx() {
  const { writeContract, data: hash, isPending, error } = useWriteContract()
  const { isLoading: isConfirming, isSuccess } = useWaitForTransactionReceipt({ hash })
  useIndexAfterTx(hash, isSuccess)
  return { writeContract, hash, isPending, isConfirming, isSuccess, error }
}

/** Registers a transcript. `holderCommitment` and `metadataCID` come from POST /api/ipfs/upload. */
export function useRegisterTranscript() {
  const t = useTx()
  function register(registryAddress: Address, holderCommitment: Hex, fileHash: Hex, metadataCID: string) {
    t.writeContract({ address: registryAddress, abi: transcriptRegistryAbi, functionName: "registerTranscript", args: [holderCommitment, fileHash, metadataCID], chainId: CHAIN.id })
  }
  return { register, ...t }
}

export function useRevokeTranscript() {
  const t = useTx()
  function revoke(registryAddress: Address, recordId: Hex, reason: string) {
    t.writeContract({ address: registryAddress, abi: transcriptRegistryAbi, functionName: "revokeTranscript", args: [recordId, reason], chainId: CHAIN.id })
  }
  return { revoke, ...t }
}

/** Issues a corrected transcript and marks the old one Superseded (pointing to the new one). */
export function useSupersedeTranscript() {
  const t = useTx()
  function supersede(registryAddress: Address, oldRecordId: Hex, holderCommitment: Hex, newFileHash: Hex, metadataCID: string, reason: string) {
    t.writeContract({ address: registryAddress, abi: transcriptRegistryAbi, functionName: "supersedeTranscript", args: [oldRecordId, holderCommitment, newFileHash, metadataCID, reason], chainId: CHAIN.id })
  }
  return { supersede, ...t }
}
