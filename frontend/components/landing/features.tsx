"use client"

import { useTranslations } from "next-intl"
import { FileLock2, KeyRound, BadgeCheck, Layers } from "lucide-react"

/** What the platform guarantees, as a plain two-column list rather than a grid of cards. */
export function Features() {
  const t = useTranslations("Features")

  const features = [
    { title: t("feature1Title"), description: t("feature1Desc"), icon: FileLock2 },
    { title: t("feature2Title"), description: t("feature2Desc"), icon: KeyRound },
    { title: t("feature3Title"), description: t("feature3Desc"), icon: BadgeCheck },
    { title: t("feature4Title"), description: t("feature4Desc"), icon: Layers },
  ]

  return (
    <section id="features" aria-labelledby="features-heading" className="scroll-mt-20 border-t border-border bg-ca-surface-2 py-24 md:py-32">
      <div className="mx-auto grid max-w-6xl gap-12 px-6 md:grid-cols-[0.8fr_1.2fr] md:gap-16">
        <h2 id="features-heading" className="max-w-[16ch] text-3xl font-bold leading-tight tracking-[-0.025em] text-foreground md:sticky md:top-28 md:self-start md:text-5xl">
          {t("title")}
        </h2>

        <dl className="grid gap-x-10 sm:grid-cols-2">
          {features.map(({ title, description, icon: Icon }) => (
            <div key={title} className="border-t border-border py-7">
              <dt className="flex items-center gap-3 text-lg font-bold text-foreground">
                <Icon className="size-5 shrink-0 text-ca-accent" aria-hidden />
                {title}
              </dt>
              <dd className="mt-3 text-[15px] leading-relaxed text-muted-foreground">{description}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  )
}
