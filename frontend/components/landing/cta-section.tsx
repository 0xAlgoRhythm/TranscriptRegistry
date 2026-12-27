"use client"

import { Link } from "@/i18n/routing"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"

/**
 * Closing invitation for universities: the one block on the page set in solid seal green.
 * Uses primary / primary-foreground, which keep 6.5:1 (light) and 7.4:1 (dark) contrast.
 */
export function CTASection() {
  const t = useTranslations("CTA")

  return (
    <section aria-labelledby="cta-heading" className="bg-background py-24 md:py-28">
      <div className="mx-auto max-w-6xl px-6">
        <div className="grid gap-8 rounded-lg bg-primary px-8 py-12 text-primary-foreground md:grid-cols-[1fr_auto] md:items-end md:px-14 md:py-16">
          <div>
            <h2 id="cta-heading" className="max-w-[22ch] text-3xl font-bold leading-tight tracking-[-0.025em] md:text-4xl">
              {t("title")}
            </h2>
            <p className="mt-4 max-w-[56ch] text-base leading-relaxed opacity-90">{t("desc")}</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button asChild size="lg" className="h-12 rounded-md bg-background px-6 text-sm font-semibold text-foreground hover:bg-background/90">
              <a href="#contact">{t("primary")}</a>
            </Button>
            <Button asChild size="lg" variant="outline" className="h-12 rounded-md border-primary-foreground/40 bg-transparent px-6 text-sm font-semibold text-primary-foreground hover:bg-black/10 hover:text-primary-foreground">
              <Link href="/dashboard">{t("secondary")}</Link>
            </Button>
          </div>
        </div>
      </div>
    </section>
  )
}
