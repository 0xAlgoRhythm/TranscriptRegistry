"use client"

import { useState } from "react"
import { motion } from "framer-motion"
import { Button } from "@/components/ui/button"
import { Mail, MessageSquare, ArrowRight, CheckCircle2 } from "lucide-react"
import { useTranslations } from "next-intl"

export function ContactSection() {
  const t = useTranslations("Contact")
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isSuccess, setIsSuccess] = useState(false)
  const [error, setError] = useState("")

  // Posts to the API's /api/contact, which emails the team inbox with Reply-To set to the visitor.
  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    // Keep the form element: React clears e.currentTarget once the handler awaits.
    const form = e.currentTarget
    const data = new FormData(form)
    const field = (name: string) => String(data.get(name) ?? "")
    setIsSubmitting(true)
    setError("")

    try {
      const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL ?? ""}/api/contact`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: field("name"), email: field("email"), message: field("message"), website: field("website") }),
      })
      if (res.ok) {
        setIsSuccess(true)
        form.reset()
        setTimeout(() => setIsSuccess(false), 6000)
      } else {
        const body: unknown = await res.json().catch(() => null)
        const msg = body && typeof body === "object" && "error" in body && typeof body.error === "string" ? body.error : null
        setError(res.status === 429 ? "Too many messages from this connection. Try again in a few minutes." : msg ?? "Your message wasn't sent. Try again in a minute.")
      }
    } catch (err) {
      console.error("Contact form submission failed:", err)
      setError("Your message wasn't sent. Check your connection and try again.")
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <section className="relative overflow-hidden py-24 md:py-32" id="contact">
      {/* Background Meshes */}
      <div className="absolute top-0 right-0 h-full w-full bg-[radial-gradient(ellipse_at_top_right,rgba(114,28,190,0.08),transparent_50%)]" />
      <div className="absolute bottom-0 left-0 h-full w-full bg-[radial-gradient(ellipse_at_bottom_left,rgba(108,91,240,0.05),transparent_50%)]" />

      <div className="relative mx-auto max-w-6xl px-6">
        <div className="grid gap-16 md:grid-cols-2 md:gap-8 lg:gap-16 items-center">
          
          <motion.div 
            initial={{ opacity: 0, x: -30 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6 }}
            className="space-y-6"
          >
            <div className="inline-flex items-center gap-2 rounded-full border border-ca-accent/30 bg-ca-accent/10 px-3 py-1 text-xs font-medium tracking-wide text-ca-accent uppercase">
              <MessageSquare className="h-3.5 w-3.5" />
              {t("label")}
            </div>
            
            <h2 className="text-4xl font-display font-light md:text-5xl lg:text-6xl">
              {t("titleLine1")} <br />
              <strong className="font-semibold text-foreground">{t("titleLine2")}</strong>
            </h2>
            
            <p className="max-w-md text-muted-foreground leading-relaxed">
              {t("desc")}
            </p>

            <div className="pt-4 flex flex-col gap-4">
              <div className="flex items-center gap-4 rounded-xl border border-border bg-card p-4 shadow-sm">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ca-accent/20 text-ca-accent">
                  <Mail className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">{t("emailUs")}</p>
                  <p className="text-sm font-medium">hello@okyerejayconsult.tech</p>
                </div>
              </div>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 30 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6, delay: 0.2 }}
          >
            <div className="rounded-2xl border border-border bg-card p-8 shadow-xl relative overflow-hidden">
              {/* Form Glow */}
              <div className="absolute -top-32 -right-32 h-64 w-64 rounded-full bg-ca-accent opacity-[0.07] blur-3xl" />
              
              <form onSubmit={handleSubmit} className="relative z-10 space-y-5">
                <div className="space-y-2">
                  <label htmlFor="name" className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{t("nameLabel")}</label>
                  <input
                    type="text"
                    name="name"
                    id="name"
                    required
                    maxLength={200}
                    className="w-full rounded-lg border border-border bg-ca-surface-2 px-4 py-3 text-sm outline-none transition-colors focus:border-ca-accent focus:bg-ca-surface text-foreground"
                    placeholder={t("namePlaceholder")}
                  />
                </div>
                
                <div className="space-y-2">
                  <label htmlFor="email" className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{t("emailLabel")}</label>
                  <input
                    type="email"
                    name="email"
                    id="email"
                    required
                    maxLength={254}
                    className="w-full rounded-lg border border-border bg-ca-surface-2 px-4 py-3 text-sm outline-none transition-colors focus:border-ca-accent focus:bg-ca-surface text-foreground"
                    placeholder={t("emailPlaceholder")}
                  />
                </div>
                
                <div className="space-y-2">
                  <label htmlFor="message" className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{t("msgLabel")}</label>
                  <textarea
                    name="message"
                    id="message"
                    required
                    maxLength={5000}
                    rows={4}
                    className="w-full resize-none rounded-lg border border-border bg-ca-surface-2 px-4 py-3 text-sm outline-none transition-colors focus:border-ca-accent focus:bg-ca-surface text-foreground"
                    placeholder={t("msgPlaceholder")}
                  ></textarea>
                </div>

                {/* Honeypot: hidden from people and screen readers; bots that fill it are ignored by the API. */}
                <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
                  <label htmlFor="website">Website</label>
                  <input type="text" name="website" id="website" tabIndex={-1} autoComplete="off" />
                </div>

                <Button
                  type="submit"
                  disabled={isSubmitting || isSuccess}
                  className="w-full bg-ca-accent hover:bg-ca-accent-hover text-white py-6"
                >
                  {isSubmitting ? (
                    <span className="flex items-center gap-2">{t("btnSending")}</span>
                  ) : isSuccess ? (
                    <span className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4" /> {t("btnSent")}</span>
                  ) : (
                    <span className="flex items-center gap-2">{t("btnSend")} <ArrowRight className="h-4 w-4" /></span>
                  )}
                </Button>
                <p role="status" className="min-h-5 text-sm text-ca-danger">{error}</p>
              </form>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  )
}
