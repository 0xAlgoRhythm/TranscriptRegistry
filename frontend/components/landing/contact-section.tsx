"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { CheckCircle2, Mail } from "lucide-react"
import { useTranslations } from "next-intl"

type SendState = "idle" | "sending" | "sent" | "failed"

const fieldClass =
  "w-full rounded-md border border-input bg-background px-4 py-3 text-[15px] text-foreground outline-none transition-colors placeholder:text-muted-foreground/70 focus-visible:border-ca-accent focus-visible:ring-2 focus-visible:ring-ring"

export function ContactSection() {
  const t = useTranslations("Contact")
  const [state, setState] = useState<SendState>("idle")

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    // Keep the form element: React clears e.currentTarget once the handler awaits.
    const form = e.currentTarget
    setState("sending")

    const formData = new FormData(form)
    const accessKey = process.env.NEXT_PUBLIC_WEB3FORMS_KEY || "YOUR_WEB3FORMS_ACCESS_KEY"
    formData.append("access_key", accessKey)

    try {
      const res = await fetch("https://api.web3forms.com/submit", { method: "POST", body: formData })
      const data = await res.json()
      if (data.success) {
        setState("sent")
        form.reset()
        setTimeout(() => setState("idle"), 5000)
      } else {
        setState("failed")
      }
    } catch (error) {
      console.error("Contact form submission failed:", error)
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

        <form onSubmit={handleSubmit} className="space-y-5 rounded-lg border border-border bg-card p-6 md:p-8">
          <div className="space-y-2">
            <label htmlFor="name" className="text-sm font-medium text-foreground">{t("nameLabel")}</label>
            <input type="text" name="name" id="name" required autoComplete="organization" className={fieldClass} placeholder={t("namePlaceholder")} />
          </div>
          <div className="space-y-2">
            <label htmlFor="email" className="text-sm font-medium text-foreground">{t("emailLabel")}</label>
            <input type="email" name="email" id="email" required autoComplete="email" className={fieldClass} placeholder={t("emailPlaceholder")} />
          </div>
          <div className="space-y-2">
            <label htmlFor="message" className="text-sm font-medium text-foreground">{t("msgLabel")}</label>
            <textarea name="message" id="message" required rows={4} className={`${fieldClass} resize-none`} placeholder={t("msgPlaceholder")} />
          </div>

          <input type="hidden" name="subject" value="New CredAxis Partnership Inquiry" />
          <input type="hidden" name="from_name" value="CredAxis Web3Forms" />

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
          <p role="status" className="min-h-5 text-sm text-ca-danger">
            {state === "failed" ? t("sendFailed") : ""}
          </p>
        </form>
      </div>
    </section>
  )
}
