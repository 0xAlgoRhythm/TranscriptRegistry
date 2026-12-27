"use client"

import { useTranslations } from "next-intl"

/**
 * One journey across the three roles: a university issues, the student shares, a verifier checks.
 * It is a real sequence, so the stations are numbered and joined by a line.
 */
export function HowItWorks() {
  const t = useTranslations("HowItWorks")

  const stations = [
    { role: t("role1"), steps: [t("role1Step1"), t("role1Step2"), t("role1Step3")] },
    { role: t("role2"), steps: [t("role2Step1"), t("role2Step2"), t("role2Step3")] },
    { role: t("role3"), steps: [t("role3Step1"), t("role3Step2"), t("role3Step3")] },
  ]

  return (
    <section id="how-it-works" aria-labelledby="how-heading" className="scroll-mt-20 bg-background py-24 md:py-32">
      <div className="mx-auto max-w-6xl px-6">
        <h2 id="how-heading" className="max-w-[20ch] text-3xl font-bold leading-tight tracking-[-0.025em] text-foreground md:text-5xl">
          {t("title")}
        </h2>
        <p className="mt-4 max-w-[60ch] text-base leading-relaxed text-muted-foreground">{t("intro")}</p>

        <div className="relative mt-16">
          {/* The line that joins the stations (horizontal on desktop, vertical on mobile) */}
          <div aria-hidden className="absolute top-5 bottom-5 left-5 w-px bg-ca-border-accent md:right-[calc((100%_-_5rem)/3_-_1.25rem)] md:bottom-auto md:h-px md:w-auto" />
          <ol className="relative grid gap-12 md:grid-cols-3 md:gap-10">
          {stations.map((s, i) => (
            <li key={s.role} className="relative pl-16 md:pl-0">
              <span className="absolute left-0 top-0 flex size-10 items-center justify-center rounded-full border-2 border-ca-accent bg-background text-sm font-bold text-ca-accent md:static">
                {i + 1}
              </span>
              <h3 className="text-xl font-bold text-foreground md:mt-6">{s.role}</h3>
              <ul className="mt-4 space-y-3">
                {s.steps.map((step) => (
                  <li key={step} className="border-l-2 border-border pl-4 text-[15px] leading-relaxed text-muted-foreground">
                    {step}
                  </li>
                ))}
              </ul>
            </li>
          ))}
          </ol>
        </div>
      </div>
    </section>
  )
}
