import { Link } from "@/i18n/routing"
import { Logo } from "@/components/ui/logo"
import { useTranslations } from "next-intl"

export function Footer() {
  const n = useTranslations("Navbar")
  const t = useTranslations("Footer")

  const links = [
    { href: "/verify", label: n("verify") },
    { href: "/dashboard", label: n("dashboard") },
    { href: "/docs", label: n("docs") },
    { href: "#how-it-works", label: n("howItWorks") },
  ]

  return (
    <footer className="border-t border-border bg-background py-10">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-6 md:flex-row md:items-center md:justify-between">
        <Logo size="sm" />
        <nav aria-label="Footer">
          <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted-foreground">
            {links.map((l) => (
              <li key={l.href}>
                <Link href={l.href} className="transition-colors hover:text-foreground">
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <p className="text-sm text-muted-foreground">{t("builtOn")}</p>
      </div>
    </footer>
  )
}
