"use client"

import { useReadContract, useWriteContract, useWaitForTransactionReceipt } from "wagmi"
import { isAddress, type Address } from "viem"
import { universityFactoryAbi, CONTRACT_ADDRESSES, CHAIN } from "@/lib/contracts"
import { useIndexAfterTx } from "@/hooks/use-index-after-tx"

const factoryAddress = CONTRACT_ADDRESSES.universityFactory

export function usePlatformStats() {
  return useReadContract({
    address: factoryAddress,
    abi: universityFactoryAbi,
    functionName: "getPlatformStats",
    chainId: CHAIN.id,
    query: { enabled: !!factoryAddress },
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
    query: { enabled: !!factoryAddress },
  })
}

export function useActiveUniversities(offset: bigint, limit: bigint) {
  return useReadContract({
    address: factoryAddress,
    abi: universityFactoryAbi,
    functionName: "getActiveUniversities",
    args: [offset, limit],
    chainId: CHAIN.id,
    query: { enabled: !!factoryAddress },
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

export function useDeployUniversity() {
  const { writeContract, data: hash, isPending, error } = useWriteContract()
  const { isLoading: isConfirming, isSuccess } = useWaitForTransactionReceipt({ hash })
  useIndexAfterTx(hash, isSuccess)

  function deploy(universityName: string, registrar: Address) {
    writeContract({
      address: factoryAddress,
      abi: universityFactoryAbi,
      functionName: "deployUniversityProxy",
      args: [universityName, registrar],
      chainId: CHAIN.id,
    })
  }

  return { deploy, hash, isPending, isConfirming, isSuccess, error }
}

export function useDeactivateUniversity() {
  const { writeContract, data: hash, isPending, error } = useWriteContract()
  const { isLoading: isConfirming, isSuccess } = useWaitForTransactionReceipt({ hash })
  useIndexAfterTx(hash, isSuccess)

  function deactivate(universityId: bigint, reason: string) {
    writeContract({
      address: factoryAddress,
      abi: universityFactoryAbi,
      functionName: "deactivateUniversity",
      args: [universityId, reason],
      chainId: CHAIN.id,
    })
  }

  return { deactivate, hash, isPending, isConfirming, isSuccess, error }
}

export function useReactivateUniversity() {
  const { writeContract, data: hash, isPending, error } = useWriteContract()
  const { isLoading: isConfirming, isSuccess } = useWaitForTransactionReceipt({ hash })
  useIndexAfterTx(hash, isSuccess)

  function reactivate(universityId: bigint) {
    writeContract({
      address: factoryAddress,
      abi: universityFactoryAbi,
      functionName: "reactivateUniversity",
      args: [universityId],
      chainId: CHAIN.id,
    })
  }

  return { reactivate, hash, isPending, isConfirming, isSuccess, error }
}
