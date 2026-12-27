// Unit tests for the contact-form validation and mailer configuration.
// Run: node --experimental-strip-types --test test/contact.test.mjs
import { test } from "node:test"
import assert from "node:assert/strict"
import { parseContact, isSpam, contactMailerConfig, buildContactEmail } from "../lib/contact.ts"

const good = { name: "Ama Mensah", email: "ama@uni.edu.gh", message: "We want to issue transcripts." }

test("a complete message is accepted and trimmed", () => {
  const r = parseContact({ ...good, name: "  Ama Mensah  " })
  assert.equal(r.ok, true)
  assert.equal(r.value.name, "Ama Mensah")
})

test("missing or non-string fields are rejected", () => {
  assert.equal(parseContact(null).ok, false)
  assert.equal(parseContact({ ...good, email: undefined }).ok, false)
  assert.equal(parseContact({ ...good, message: 42 }).ok, false)
  assert.equal(parseContact({ ...good, name: "   " }).ok, false)
})

test("invalid emails and over-long fields are rejected", () => {
  for (const email of ["no-at-sign", "a@b", "a b@c.com", "<a@b.com>"]) assert.equal(parseContact({ ...good, email }).ok, false, email)
  assert.equal(parseContact({ ...good, name: "x".repeat(201) }).ok, false)
  assert.equal(parseContact({ ...good, message: "x".repeat(5001) }).ok, false)
})

test("line breaks cannot be smuggled into single-line fields (header injection)", () => {
  const r = parseContact({ ...good, name: "Ama\r\nBcc: victim@example.com" })
  assert.equal(r.ok, true)
  assert.doesNotMatch(r.value.name, /[\r\n]/)
})

test("the message keeps its line breaks", () => {
  const r = parseContact({ ...good, message: "line one\nline two" })
  assert.equal(r.value.message, "line one\nline two")
})

test("the honeypot field marks spam", () => {
  assert.equal(isSpam({ ...good, website: "http://spam" }), true)
  assert.equal(isSpam({ ...good, website: "" }), false)
  assert.equal(isSpam(good), false)
})

test("the mailer is disabled until host, user and password are set", () => {
  assert.equal(contactMailerConfig({}), null)
  assert.equal(contactMailerConfig({ CONTACT_SMTP_HOST: "smtp.x", CONTACT_SMTP_USER: "u@x.io" }), null)
  const cfg = contactMailerConfig({ CONTACT_SMTP_HOST: "smtp.x", CONTACT_SMTP_USER: "u@x.io", CONTACT_SMTP_PASS: "p w" })
  assert.equal(cfg.port, 465)
  assert.equal(cfg.to, "u@x.io")
  assert.equal(cfg.pass, "pw")
})

test("the visitor goes in Reply-To, never From", () => {
  const cfg = contactMailerConfig({ CONTACT_SMTP_HOST: "smtp.x", CONTACT_SMTP_USER: "team@x.io", CONTACT_SMTP_PASS: "p", CONTACT_TO: "inbox@x.io" })
  const mail = buildContactEmail(good, cfg, "https://site")
  assert.equal(mail.to, "inbox@x.io")
  assert.match(mail.from, /team@x\.io/)
  assert.deepEqual(mail.replyTo, { name: good.name, address: good.email })
  assert.equal("html" in mail, false)
})
