"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { CheckCircle2, Mail } from "lucide-react"
import { useTranslations } from "next-intl"
import { sendContactMessage } from "@/lib/api"

type SendState = "idle" | "sending" | "sent" | "failed"

const fieldClass =
  "w-full rounded-md border border-input bg-background px-4 py-3 text-[15px] text-foreground outline-none transition-colors placeholder:text-muted-foreground/70 focus-visible:border-ca-accent focus-visible:ring-2 focus-visible:ring-ring"

export function ContactSection() {
  const t = useTranslations("Contact")
  const [state, setState] = useState<SendState>("idle")
  const [error, setError] = useState("")

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    // Keep the form element: React clears e.currentTarget once the handler awaits.
    const form = e.currentTarget
    const data = new FormData(form)
    const field = (name: string) => String(data.get(name) ?? "")
    setState("sending")
    setError("")

    try {
      await sendContactMessage({ name: field("name"), email: field("email"), message: field("message"), website: field("website") })
      setState("sent")
      form.reset()
      setTimeout(() => setState("idle"), 6000)
    } catch (err) {
      setError(err instanceof Error ? err.message : t("sendFailed"))
      setState("failed")
    }
  }

  return (
    <section id="contact" aria-labelledby="contact-heading" className="scroll-mt-20 border-t border-border bg-ca-surface-2 py-24 md:py-32">
      <div className="mx-auto grid max-w-6xl gap-14 px-6 md:grid-cols-2 md:gap-16">
        <div>
          <h2 id="contact-heading" className="max-w-[18ch] text-3xl font-bold leading-tight tracking-[-0.025em] text-foreground md:text-5xl">
            {t("title")}
          </h2>
          <p className="mt-5 max-w-[52ch] text-base leading-relaxed text-muted-foreground">{t("desc")}</p>
          <p className="mt-8 flex items-center gap-3 text-[15px] text-foreground">
            <Mail className="size-5 text-ca-accent" aria-hidden />
            <span>
              {t("emailUs")}{" "}
              <a href="mailto:hello@okyerejayconsult.tech" className="font-semibold underline decoration-ca-accent/40 underline-offset-4 hover:decoration-ca-accent">
                hello@okyerejayconsult.tech
              </a>
            </span>
          </p>
        </div>

        <form onSubmit={handleSubmit} className="relative space-y-5 rounded-lg border border-border bg-card p-6 md:p-8">
          <div className="space-y-2">
            <label htmlFor="name" className="text-sm font-medium text-foreground">{t("nameLabel")}</label>
            <input type="text" name="name" id="name" required maxLength={200} autoComplete="organization" className={fieldClass} placeholder={t("namePlaceholder")} />
          </div>
          <div className="space-y-2">
            <label htmlFor="email" className="text-sm font-medium text-foreground">{t("emailLabel")}</label>
            <input type="email" name="email" id="email" required maxLength={254} autoComplete="email" className={fieldClass} placeholder={t("emailPlaceholder")} />
          </div>
          <div className="space-y-2">
            <label htmlFor="message" className="text-sm font-medium text-foreground">{t("msgLabel")}</label>
            <textarea name="message" id="message" required maxLength={5000} rows={5} className={`${fieldClass} resize-none`} placeholder={t("msgPlaceholder")} />
          </div>

          {/* Honeypot: hidden from people and screen readers; bots that fill it are ignored by the API. */}
          <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
            <label htmlFor="website">Website</label>
            <input type="text" name="website" id="website" tabIndex={-1} autoComplete="off" />
          </div>

          <Button
            type="submit"
            disabled={state === "sending" || state === "sent"}
            className="h-12 w-full rounded-md bg-ca-accent text-sm font-semibold text-white hover:bg-ca-accent-hover"
          >
            {state === "sending" ? (
              t("btnSending")
            ) : state === "sent" ? (
              <span className="flex items-center gap-2"><CheckCircle2 className="size-4" aria-hidden /> {t("btnSent")}</span>
            ) : (
              t("btnSend")
            )}
          </Button>
          <p role="status" className="min-h-5 text-sm">
            {state === "failed" && <span className="text-ca-danger">{error || t("sendFailed")}</span>}
            {state === "sent" && <span className="text-ca-success">{t("sentNote")}</span>}
          </p>
        </form>
      </div>
    </section>
  )
}
