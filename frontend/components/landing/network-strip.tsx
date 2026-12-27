"use client"

import Image from "next/image"
import { useQuery } from "@tanstack/react-query"
import { useTranslations } from "next-intl"
import { fetchPlatformStats } from "@/lib/api"

interface PlatformStats {
  totalUniversities: number
  totalTranscripts: number
  totalVerifications: number
}

const PILOTS = [
  { name: "Kwame Nkrumah University of Science and Technology", short: "KNUST", logo: "/knust.jpg" },
  { name: "University of Cape Coast", short: "UCC", logo: "/ucc.png" },
  { name: "University of Education, Winneba", short: "UEW", logo: "/uew.png" },
]

/**
 * Live registry numbers (counted from the chain by the indexer) next to the pilot universities.
 * Replaces the old hard-coded marketing figures, so the page never claims more than the chain shows.
 */
export function NetworkStrip() {
  const t = useTranslations("Network")
  const { data, isError } = useQuery<PlatformStats>({
    queryKey: ["platform-stats"],
    queryFn: fetchPlatformStats,
    staleTime: 60_000,
  })

  const format = (n: number | undefined) => (typeof n === "number" ? n.toLocaleString() : "–")
  const figures = [
    { value: format(data?.totalUniversities), label: t("universities") },
    { value: format(data?.totalTranscripts), label: t("transcripts") },
    { value: format(data?.totalVerifications), label: t("verifications") },
  ]

  return (
    <section aria-labelledby="network-heading" className="border-y border-border bg-ca-surface-2">
      <div className="mx-auto grid max-w-6xl gap-10 px-6 py-12 md:grid-cols-[1fr_auto] md:items-center md:gap-16">
        <div>
          <h2 id="network-heading" className="text-sm font-semibold text-foreground">
            {t("title")}
          </h2>
          <dl className="mt-5 grid grid-cols-3 gap-6 md:max-w-lg">
            {figures.map((f) => (
              // dt must precede dd in a <dl>; flex-col-reverse shows the number first.
              <div key={f.label} className="flex flex-col-reverse">
                <dt className="mt-1 text-sm leading-snug text-muted-foreground">{f.label}</dt>
                <dd className="text-3xl font-bold tracking-tight text-foreground tabular-nums md:text-4xl" aria-live="polite">
                  {f.value}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-5 text-xs text-muted-foreground">{isError ? t("unavailable") : t("source")}</p>
        </div>

        <div>
          <h3 className="text-sm font-semibold text-foreground">{t("pilots")}</h3>
          <ul className="mt-4 flex flex-wrap items-center gap-5">
            {PILOTS.map((u) => (
              <li key={u.short} className="flex items-center gap-2.5" title={u.name}>
                <Image src={u.logo} alt="" width={36} height={36} className="size-9 rounded-full border border-border bg-card object-contain" />
                <span className="text-sm font-semibold text-foreground">{u.short}</span>
                <span className="sr-only">{u.name}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}
