/**
 * Build-time allowlists used only to pick the right UI for platform admins.
 *
 * These lists are not an authorization mechanism. They are public (NEXT_PUBLIC_*), so
 * the browser can read them, and the backend enforces every admin route independently.
 * The on-chain platform admin (read from the factory contract) remains the source of truth.
 *
 * NEXT_PUBLIC_ADMIN_EMAILS   comma-separated account emails
 * NEXT_PUBLIC_ADMIN_WALLETS  comma-separated wallet addresses
 * NEXT_PUBLIC_ADMIN_EMAIL    single email, kept for backward compatibility
 *
 * Nothing is hardcoded: with no configuration, no one gets the shortcut.
 */
function parseList(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
}

const ADMIN_EMAILS = new Set([
  ...parseList(process.env.NEXT_PUBLIC_ADMIN_EMAILS),
  ...parseList(process.env.NEXT_PUBLIC_ADMIN_EMAIL),
])

const ADMIN_WALLETS = new Set(parseList(process.env.NEXT_PUBLIC_ADMIN_WALLETS))

export function isConfiguredAdminEmail(email: string | null | undefined): boolean {
  return !!email && ADMIN_EMAILS.has(email.trim().toLowerCase())
}

export function hasConfiguredAdminWallet(addresses: readonly string[]): boolean {
  return addresses.some((address) => ADMIN_WALLETS.has(address.trim().toLowerCase()))
}
