/**
 * Landing-page contact form: validation and the mailer that forwards messages to the team inbox.
 *
 * The contact mailer is separate from the app's transactional mailer (OTP codes, access requests),
 * so it can send from the team's own mailbox (CONTACT_SMTP_*) without changing those emails.
 * The visitor's address goes in Reply-To, never From: sending "from" an arbitrary visitor
 * address would fail SPF/DMARC and could be used to spoof mail.
 */
import nodemailer, { type Transporter } from "nodemailer"

export interface ContactMessage {
  name: string
  email: string
  message: string
}

export type ContactParseResult = { ok: true; value: ContactMessage } | { ok: false; error: string }

const LIMITS = { name: 200, email: 254, message: 5000 } as const
// Deliberately simple: one @, no spaces, a dot in the domain. The mail server is the real check.
const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/

/** Removes control characters (including CR/LF, which could inject mail headers) and trims. */
function clean(value: string, keepNewlines: boolean): string {
  const pattern = keepNewlines ? /[\u0000-\u0009\u000B\u000C\u000E-\u001F\u007F]/g : /[\u0000-\u001F\u007F]/g
  return value.replace(pattern, " ").trim()
}

/** Validates and normalises an untrusted request body. Check isSpam() separately. */
export function parseContact(body: unknown): ContactParseResult {
  if (!body || typeof body !== "object") return { ok: false, error: "Send the form fields as JSON." }
  const b = body as Record<string, unknown>
  if (typeof b.name !== "string" || typeof b.email !== "string" || typeof b.message !== "string") {
    return { ok: false, error: "Name, email and message are required." }
  }

  const name = clean(b.name, false)
  const email = clean(b.email, false)
  const message = clean(b.message, true)

  if (!name || !email || !message) return { ok: false, error: "Name, email and message are required." }
  if (name.length > LIMITS.name) return { ok: false, error: `Name must be at most ${LIMITS.name} characters.` }
  if (email.length > LIMITS.email || !EMAIL_RE.test(email)) return { ok: false, error: "Enter a valid email address." }
  if (message.length > LIMITS.message) return { ok: false, error: `Message must be at most ${LIMITS.message} characters.` }

  return { ok: true, value: { name, email, message } }
}

/** True when the hidden honeypot field was filled in, which only bots do. */
export function isSpam(body: unknown): boolean {
  if (!body || typeof body !== "object") return false
  const trap = (body as Record<string, unknown>).website
  return typeof trap === "string" && trap.trim() !== ""
}

export interface ContactMailerConfig {
  host: string
  port: number
  user: string
  pass: string
  to: string
  from: string
}

/** Reads CONTACT_SMTP_* / CONTACT_TO. Returns null (contact form disabled) when anything is missing. */
export function contactMailerConfig(env: Record<string, string | undefined>): ContactMailerConfig | null {
  const host = env.CONTACT_SMTP_HOST?.trim()
  const user = env.CONTACT_SMTP_USER?.trim()
  const pass = env.CONTACT_SMTP_PASS?.replace(/\s/g, "")
  const to = env.CONTACT_TO?.trim() || user
  if (!host || !user || !pass || !to) return null
  const port = Number(env.CONTACT_SMTP_PORT || 465)
  return { host, port, user, pass, to, from: env.CONTACT_FROM?.trim() || `CredAxis contact form <${user}>` }
}

export function createContactTransport(cfg: ContactMailerConfig): Transporter {
  return nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.port === 465,
    auth: { user: cfg.user, pass: cfg.pass },
    // Serverless functions have short lifetimes: fail fast instead of hanging the request.
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  })
}

/** Plain-text email (no HTML, so nothing the visitor typed can be rendered as markup). */
export function buildContactEmail(msg: ContactMessage, cfg: ContactMailerConfig, site: string) {
  return {
    from: cfg.from,
    to: cfg.to,
    replyTo: { name: msg.name, address: msg.email },
    subject: `CredAxis contact: ${msg.name}`.slice(0, 180),
    text: [`From: ${msg.name} <${msg.email}>`, `Site: ${site}`, "", msg.message, "", "Reply to this email to answer them directly."].join("\n"),
  }
}
