"use client"

import { Link } from "@/i18n/routing"
import { motion, useReducedMotion } from "framer-motion"
import { useTranslations } from "next-intl"
import { Check } from "lucide-react"
import { Button } from "@/components/ui/button"

/** Illustrative record shown on the slip. Labelled "Sample record" in the UI; not real student data. */
const SAMPLE = {
  university: "Kwame Nkrumah University of Science and Technology",
  programme: "BSc Computer Science",
  issued: "12 Jul 2026",
  recordId: "0x7f3a…c41e",
}

/**
 * Landing hero. The memorable element is the verification slip on the right: the record as an
 * employer sees it after checking it, with a seal that stamps down once on load.
 */
export function Hero() {
  const t = useTranslations("Hero")

  return (
    <section className="relative overflow-hidden bg-background pt-28 pb-20 md:pt-36 md:pb-28">
      <div className="mx-auto grid max-w-6xl items-center gap-14 px-6 md:grid-cols-[1.1fr_0.9fr] md:gap-10">
        <div>
          <h1 className="max-w-[14ch] text-[clamp(2.6rem,6.2vw,4.75rem)] font-bold leading-[1.02] tracking-[-0.035em] text-foreground">
            {t("title")}
          </h1>
          <p className="mt-6 max-w-[52ch] text-base leading-relaxed text-muted-foreground md:text-lg">
            {t("subtitle")}
          </p>
          <div className="mt-9 flex flex-wrap gap-3">
            <Button asChild size="lg" className="h-12 rounded-md bg-ca-accent px-6 text-sm font-semibold text-white hover:bg-ca-accent-hover">
              <Link href="/verify">{t("verifyRecord")}</Link>
            </Button>
            <Button asChild size="lg" variant="outline" className="h-12 rounded-md border-border bg-card px-6 text-sm font-semibold text-foreground hover:border-ca-accent hover:bg-card">
              <Link href="/dashboard">{t("launchApp")}</Link>
            </Button>
          </div>
        </div>

        <VerificationSlip />
      </div>
    </section>
  )
}

function VerificationSlip() {
  const t = useTranslations("Hero")
  const reduceMotion = useReducedMotion()

  return (
    <figure className="relative mx-auto w-full max-w-md">
      {/* Fine certificate linework behind the slip */}
      <div
        aria-hidden
        className="absolute -inset-6 rounded-xl text-ca-accent opacity-[0.07] [background-image:repeating-linear-gradient(135deg,currentColor_0,currentColor_1px,transparent_1px,transparent_7px)]"
      />

      <div className="relative rounded-lg border border-border bg-card shadow-[var(--ca-shadow-elevated)]">
        <div className="flex items-start justify-between gap-4 border-b border-border px-6 pt-5 pb-4">
          <div>
            <p className="text-sm font-semibold text-foreground">{t("slipTitle")}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">{t("slipSample")}</p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-ca-success-dim px-2.5 py-1 text-xs font-semibold text-ca-success">
            <Check className="size-3.5" strokeWidth={3} aria-hidden />
            {t("slipStatus")}
          </span>
        </div>

        <dl className="grid grid-cols-1 gap-x-6 gap-y-4 px-6 py-5 text-sm sm:grid-cols-2">
          <div className="sm:col-span-2">
            <dt className="text-xs text-muted-foreground">{t("slipIssuer")}</dt>
            <dd className="mt-1 font-semibold leading-snug text-foreground">{SAMPLE.university}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t("slipProgramme")}</dt>
            <dd className="mt-1 font-medium text-foreground">{SAMPLE.programme}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t("slipIssued")}</dt>
            <dd className="mt-1 font-medium text-foreground">{SAMPLE.issued}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs text-muted-foreground">{t("slipRecord")}</dt>
            <dd className="mt-1 font-mono text-[13px] text-foreground">{SAMPLE.recordId}</dd>
          </div>
        </dl>

        <p className="rounded-b-lg border-t border-border bg-ca-surface-2 px-6 py-3.5 pr-28 text-xs leading-relaxed text-muted-foreground">
          {t("slipChain")}
        </p>

        <motion.div
          aria-hidden
          className="absolute -right-5 -bottom-7 md:-right-8"
          initial={reduceMotion ? false : { opacity: 0, scale: 1.6, rotate: -24 }}
          animate={{ opacity: 1, scale: 1, rotate: -12 }}
          transition={{ delay: 0.55, duration: 0.45, ease: [0.2, 0.9, 0.25, 1.15] }}
        >
          <Seal />
        </motion.div>
      </div>
    </figure>
  )
}

/** Gold registrar's seal drawn in SVG. The ring text is part of the seal artwork. */
function Seal() {
  const t = useTranslations("Hero")
  return (
    <svg width="112" height="112" viewBox="0 0 120 120" className="text-ca-gold drop-shadow-sm">
      <defs>
        <path id="seal-ring" d="M60,60 m-41,0 a41,41 0 1,1 82,0 a41,41 0 1,1 -82,0" />
      </defs>
      <circle cx="60" cy="60" r="57" fill="var(--card)" />
      <circle cx="60" cy="60" r="55" fill="none" stroke="currentColor" strokeWidth="2.5" />
      <circle cx="60" cy="60" r="49" fill="none" stroke="currentColor" strokeWidth="1" strokeDasharray="1.5 3" />
      <circle cx="60" cy="60" r="31" fill="none" stroke="currentColor" strokeWidth="1.5" />
      {/* textLength stretches any translation to wrap the ring exactly (circumference ≈ 257) */}
      <text fill="currentColor" fontSize="9.5" fontWeight="700">
        <textPath href="#seal-ring" startOffset="0" textLength="250" lengthAdjust="spacing">
          {t("sealText")}
        </textPath>
      </text>
      <path d="M47 61l9 9 18-19" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
