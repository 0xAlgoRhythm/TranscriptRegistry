"use client"

import React, { createContext, useContext, useEffect, useState } from "react"
import { useAccount } from "wagmi"
import { useRoleStore, UserRole } from "@/lib/stores/role-store"
import { usePlatformAdmin } from "@/hooks/use-university-factory"
import { usePrivy } from "@privy-io/react-auth"
import { getPrivyEmail } from "@/lib/utils"
import { hasConfiguredAdminWallet, isConfiguredAdminEmail } from "@/lib/admin-config"

interface RBACContextType {
  resolvedRole: UserRole | null
  isLoading: boolean
}

interface RegistrarLookup {
  registrar: string
  registrarEmail?: string | null
}

const RBACContext =createContext<RBACContextType>({ resolvedRole: null, isLoading: true })

export function RBACProvider({ children }: { children: React.ReactNode }) {
  const { address } = useAccount()
  const { user } = usePrivy()
  const { role, setRole } = useRoleStore()
  const { data: adminAddress, isLoading: adminLoading, isError: adminError, isFetching: adminFetching } = usePlatformAdmin()
  const [resolving, setResolving] = useState(false)

  useEffect(() => {
    // 0. Check Hardcoded Platform Admin Email (Instant local check)
    const userEmail = getPrivyEmail(user)
    if (isConfiguredAdminEmail(userEmail)) {
      // Synchronous local check that avoids a flash of the wrong role.
      /* eslint-disable react-hooks/set-state-in-effect */
      setRole("admin")
      setResolving(false)
      /* eslint-enable react-hooks/set-state-in-effect */
      return
    }

    // 0b. Check configured platform admin wallets (instant local check)
    const localAddresses: string[] = []
    if (address) localAddresses.push(address.toLowerCase())
    if (user?.linkedAccounts) {
      user.linkedAccounts.forEach((acc) => {
        if (acc.type === "wallet" && acc.address) {
          localAddresses.push(acc.address.toLowerCase())
        }
      })
    }
    if (hasConfiguredAdminWallet(localAddresses)) {
      setRole("admin")
      setResolving(false)
      return
    }


    if (address) {
      if (adminLoading && !adminAddress) {
        setResolving(true)
        return
      }

      if (adminError && !adminAddress) {
        // If RPC failed and we don't have cached data, don't override the existing role
        // This prevents kicking admins to the student onboarding form if the RPC hiccups
        setResolving(false)
        return
      }
      
      const resolveRole = async () => {
        setResolving(true)
        try {
          // Keep as fallback
          const userEmail = getPrivyEmail(user)
          if (isConfiguredAdminEmail(userEmail)) {
            setRole("admin")
            setResolving(false)
            return
          }

          // Gather all associated addresses for this user (connected wallet + linked accounts)
          const userAddresses = [address.toLowerCase()]
          if (user?.linkedAccounts) {
            user.linkedAccounts.forEach(acc => {
              if (acc.type === "wallet" && acc.address) {
                userAddresses.push(acc.address.toLowerCase())
              }
            })
          }

          // 1. Check Platform Admin Wallet
          if (adminAddress) {
            const adminAddr = (adminAddress as string).toLowerCase()
            if (userAddresses.includes(adminAddr)) {
              setRole("admin")
              setResolving(false)
              return
            }
          }

          // 2. Check if Registrar via Hono API
          const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001"
          const res = await fetch(`${API_URL}/api/universities`)
          if (res.ok) {
            const universities: RegistrarLookup[] = await res.json()
            const userEmail = getPrivyEmail(user)
            const isRegistrar = universities.some(
              (u) => {
                const matchesWallet = userAddresses.includes(u.registrar.toLowerCase())
                const matchesEmail = userEmail && u.registrarEmail && u.registrarEmail.toLowerCase() === userEmail
                return matchesWallet || matchesEmail
              }
            )
            if (isRegistrar) {
              setRole("registrar")
              setResolving(false)
              return
            }
          }

          // 2.5. Check if Institution via API
          try {
            const instRes = await fetch(`${API_URL}/api/institutions/profile/${address.toLowerCase()}`)
            if (instRes.ok) {
              const instProfile = await instRes.json()
              if (instProfile && instProfile.status !== "not_registered") {
                setRole("institution")
                setResolving(false)
                return
              }
            }
          } catch (instErr) {
            console.error("Failed to check institution profile:", instErr)
          }

          // 3. Default to Student
          setRole("student")
        } catch (e) {
          console.error("Failed to resolve RBAC role:", e)
          // If network failed, don't override existing roles
        } finally {
          setResolving(false)
        }
      }

      resolveRole()
    } else {
      setRole(null)
    }
  }, [address, adminAddress, adminLoading, adminError, setRole, user])

  const isLoading = (address && adminLoading) || resolving

  return (
    <RBACContext.Provider value={{ resolvedRole: role, isLoading: !!isLoading }}>
      {children}
    </RBACContext.Provider>
  )
}

export function useRBAC() {
  return useContext(RBACContext)
}
