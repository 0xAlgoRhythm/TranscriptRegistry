"use client"

import { useReadContract, useWriteContract, useWaitForTransactionReceipt } from "wagmi"
import { useQuery } from "@tanstack/react-query"
import { isAddress, type Address } from "viem"
import { universityFactoryAbi, CONTRACT_ADDRESSES, CHAIN } from "@/lib/contracts"
import { API_URL } from "@/lib/api"
import { useIndexAfterTx } from "@/hooks/use-index-after-tx"

const factoryAddress = CONTRACT_ADDRESSES.universityFactory

/** [totalUniversities, activeUniversities] from the backend index. */
export function usePlatformStats() {
  return useQuery({
    queryKey: ["platform-stats"],
    queryFn: async () => {
      const r = await fetch(`${API_URL}/api/stats/platform`)
      const d = await r.json()
      return [BigInt(d.totalUniversities ?? 0), BigInt(d.activeUniversities ?? 0)] as const
    },
  })
}

export function usePlatformAdmin() {
  return useReadContract({
    address: factoryAddress,
    abi: universityFactoryAbi,
    functionName: "owner",
    chainId: CHAIN.id,
    query: { enabled: !!factoryAddress },
  })
}

export function useUniversityCount() {
  return useReadContract({
    address: factoryAddress,
    abi: universityFactoryAbi,
    functionName: "universityCount",
    chainId: CHAIN.id,
    query: { enabled: !!factoryAddress },
  })
}

export function useUniversity(universityId: bigint) {
  return useReadContract({
    address: factoryAddress,
    abi: universityFactoryAbi,
    functionName: "getUniversity",
    args: [universityId],
    chainId: CHAIN.id,
    query: {
      enabled: !!factoryAddress,
      select: (u) => ({
        name: u.name,
        contractAddress: u.proxyAddress,
        registrar: u.registrar,
        universityAdmin: u.universityAdmin,
        isActive: u.isActive,
        deployedAt: u.deployedAt,
      }),
    },
  })
}

export function useIsUniversityContract(address: Address) {
  return useReadContract({
    address: factoryAddress,
    abi: universityFactoryAbi,
    functionName: "isUniversityProxy",
    args: [address],
    chainId: CHAIN.id,
    query: { enabled: !!factoryAddress && !!address && isAddress(address) },
  })
}

/**
 * Deploys a registry for an institution. `universityAdmin` controls the registry (adds/removes registrars, pauses);
 * it should be an institution-controlled wallet. If omitted, the registrar wallet is used for both roles.
 */
export function useDeployUniversity() {
  const { writeContract, data: hash, isPending, error } = useWriteContract()
  const { isLoading: isConfirming, isSuccess } = useWaitForTransactionReceipt({ hash })
  useIndexAfterTx(hash, isSuccess)

  function deploy(universityName: string, registrar: Address, universityAdmin?: Address) {
    writeContract({
      address: factoryAddress,
      abi: universityFactoryAbi,
      functionName: "deployUniversityProxy",
      args: [universityName, universityAdmin ?? registrar, registrar],
      chainId: CHAIN.id,
    })
  }

  return { deploy, hash, isPending, isConfirming, isSuccess, error }
}

function useSetUniversityActive() {
  const { writeContract, data: hash, isPending, error } = useWriteContract()
  const { isLoading: isConfirming, isSuccess } = useWaitForTransactionReceipt({ hash })
  useIndexAfterTx(hash, isSuccess)
  function set(universityId: bigint, isActive: boolean, reason: string) {
    writeContract({
      address: factoryAddress,
      abi: universityFactoryAbi,
      functionName: "setUniversityActive",
      args: [universityId, isActive, reason],
      chainId: CHAIN.id,
    })
  }
  return { set, hash, isPending, isConfirming, isSuccess, error }
}

export function useDeactivateUniversity() {
  const h = useSetUniversityActive()
  return { ...h, deactivate: (id: bigint, reason: string) => h.set(id, false, reason) }
}

export function useReactivateUniversity() {
  const h = useSetUniversityActive()
  return { ...h, reactivate: (id: bigint) => h.set(id, true, "Reactivated by platform administrator") }
}
