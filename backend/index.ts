import "./lib/env.js"
import { Hono } from "hono"
import { cors } from "hono/cors"
import { db } from "./db/connection.js"
import { universities, transcripts, accessGrants, ipfsUploads, students, transcriptStatusHistory, verifications, systemAuditLogs, registrarEmails, governanceRequests, publicAccessRequests, issuedTokens, transcriptRequests, institutions, institutionRequests, cohortCodes, registrarOtps } from "./db/schema.js"
import { eq, and, sql, inArray } from "drizzle-orm"
import { startIndexer, syncOnce } from "./indexer/sync.js"
import { serve } from "@hono/node-server"
import dotenv from "dotenv"
import path from "path"
import { fileURLToPath } from "url"
import nodemailer, { type Transporter } from "nodemailer"
import { isAddress, getAddress, keccak256, toBytes, type Address, type Hex } from "viem"
import { applyPolicies, assertEveryRouteHasPolicy, currentUser, isRegistrarForUniversity, isRegistrarForRegistry, studentForUser } from "./lib/auth.js"
import { encryptMetadata, randomHex32, randomToken, generateOtp, hashOtp, otpMatches } from "./lib/crypto.js"
import { computeRecordId, holderCommitment, isBytes32, readRecordOnChain, CHAIN_ID } from "./lib/chain.js"
import { buildContactEmail, contactMailerConfig, createContactTransport, isSpam, parseContact } from "./lib/contact.js"
import { generateEmailTemplate } from "./utils/email.js"

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

dotenv.config({ path: path.resolve(__dirname, "../.env") })

const app = new Hono()


// Set up Nodemailer transport
let transporter: Transporter | null = null;
const smtpHost = process.env.SMTP_HOST;
const smtpPort = process.env.SMTP_PORT ? parseInt(process.env.SMTP_PORT) : 587;
const smtpUser = process.env.SMTP_USER || process.env.GMAIL_USER;
// Remove any inner spaces from app passwords just in case
const smtpPass = (process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD || "").replace(/\s/g, "");

if (smtpHost && smtpUser && smtpPass) {
  transporter = nodemailer.createTransport({
    host: smtpHost,
    port: smtpPort,
    secure: smtpPort === 465, // true for 465, false for other ports
    auth: {
      user: smtpUser,
      pass: smtpPass,
    },
  });
  console.log(`[EMAIL] Nodemailer initialized via ${smtpHost}`);
} else if (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) {
  const gmailPass = process.env.GMAIL_APP_PASSWORD.replace(/\s/g, "");
  transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: process.env.GMAIL_USER,
      pass: gmailPass,
    },
  });
  console.log(`[EMAIL] Nodemailer initialized with Gmail`);
} else {
  console.log(`[EMAIL] Nodemailer not initialized. Missing SMTP or GMAIL configuration in .env`);
}

// Contact-form mailer: the team's own mailbox (CONTACT_SMTP_*), separate from the transactional one above.
const contactConfig = contactMailerConfig(process.env)
const contactTransport = contactConfig ? createContactTransport(contactConfig) : null
console.log(contactConfig ? `[EMAIL] Contact form sends via ${contactConfig.host} to the team inbox` : "[EMAIL] Contact form disabled: CONTACT_SMTP_* not set")

// ─── Global BigInt JSON patch ───
// Drizzle ORM returns bigint for block_number columns. Native JSON.stringify
// throws on BigInt, so we patch it globally once at startup.
; (BigInt.prototype as any).toJSON = function () {
  return this.toString()
}

// CORS: only the configured frontends may call the API from a browser.
const ALLOWED_ORIGINS = (process.env.CORS_ORIGINS || process.env.FRONTEND_URL || "http://localhost:3000")
  .split(",").map((s) => s.trim()).filter(Boolean)
app.use("/*", cors({
  origin: (origin) => (ALLOWED_ORIGINS.includes(origin) ? origin : null),
  allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  allowHeaders: ["Content-Type", "Authorization", "X-Wallet-Address", "X-Dev-Wallet", "X-Dev-Email"],
}))

// Every route has an explicit access policy (see lib/auth.ts). Must run before routes are registered.
applyPolicies(app)

const VERSION = "2.0.0"
app.get("/", (c) => c.json({ status: "active", service: "BTCVS Transcript Registry API", version: VERSION, chainId: CHAIN_ID }))
app.get("/api", (c) => c.json({ status: "active", service: "BTCVS Transcript Registry API", version: VERSION, chainId: CHAIN_ID }))

/** Lower-case wallet of the authenticated caller (routes behind a policy always have one). */
const me = (c: any): string => currentUser(c)!.wallet.toLowerCase()

/** Transcripts whose holder is this wallet (resolved through the private upload records, not on-chain data). */
async function transcriptsForWallet(wallet: string) {
  const ups = await db.select({ fileHash: ipfsUploads.fileHash }).from(ipfsUploads).where(eq(ipfsUploads.studentWallet, wallet.toLowerCase()))
  if (!ups.length) return []
  return db.select().from(transcripts).where(inArray(transcripts.fileHash, ups.map((u) => u.fileHash.toLowerCase())))
}

/** The student who holds a transcript, via its upload record. */
async function holderOf(tx: { fileHash: string }) {
  const up = await db.query.ipfsUploads.findFirst({ where: eq(ipfsUploads.fileHash, tx.fileHash.toLowerCase()) })
  if (!up?.studentWallet) return null
  return (await db.query.students.findFirst({ where: eq(students.walletAddress, up.studentWallet) })) || null
}

/** The caller's university as registrar (first match). Admins may pass ?universityId to act for one. */
async function registrarUniversity(c: any) {
  const u = currentUser(c)!
  const wanted = Number(c.req.query("universityId"))
  const id = u.registrarOf.find((r) => r.universityId === wanted)?.universityId ?? u.registrarOf[0]?.universityId ?? (u.isAdmin && wanted >= 0 ? wanted : undefined)
  if (id === undefined) return undefined
  return db.query.universities.findFirst({ where: eq(universities.universityId, id) })
}

app.get("/api/me", async (c) => {
  const u = currentUser(c)!
  const student = await studentForUser(u)
  return c.json({ wallet: u.wallet, email: u.email, isAdmin: u.isAdmin, registrarOf: u.registrarOf, student: student ? { id: student.id, status: student.status, universityId: student.universityId } : null })
})

// ─── API Routes ───

// Helper: Add Audit Log
async function logAudit(actorType: string, actorAddress: string, action: string, details?: string) {
  try {
    await db.insert(systemAuditLogs).values({
      actorType,
      actorAddress,
      action,
      details,
    })
  } catch (err) {
    console.error("Failed to write audit log:", err)
  }
}

// Audit Logs Endpoint
app.get("/api/audit-logs", async (c) => {
  try {
    const actorAddress = c.req.query("actorAddress")
    if (actorAddress) {
      const logs = await db.select().from(systemAuditLogs)
        .where(eq(systemAuditLogs.actorAddress, actorAddress.toLowerCase()))
        .orderBy(sql`${systemAuditLogs.timestamp} DESC`)
        .limit(100)
      return c.json(logs)
    }
    const logs = await db.select().from(systemAuditLogs)
      .orderBy(sql`${systemAuditLogs.timestamp} DESC`)
      .limit(200)
    return c.json(logs)
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

app.post("/api/audit-logs", async (c) => {
  try {
    const { action, details } = await c.req.json()
    const u = currentUser(c)!
    const actorType = u.isAdmin ? "admin" : u.registrarOf.length ? "registrar" : "user"
    await logAudit(actorType, me(c), String(action || "CLIENT_EVENT").slice(0, 64), String(details || "").slice(0, 2000))
    return c.json({ success: true })
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// Registrar Settings
app.get("/api/registrar/settings/:registrarAddr", async (c) => {
  try {
    const addr = c.req.param("registrarAddr").toLowerCase()
    const uni = await db.query.universities.findFirst({
      where: eq(universities.registrar, addr)
    })
    if (!uni) return c.json({ error: "University not found" }, 404)
    const { registrarEmail, ...pub } = uni
    return c.json(pub)
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

app.post("/api/registrar/settings", async (c) => {
  try {
    const { logoUrl, stampUrl } = await c.req.json()
    const registrarAddr = me(c)
    const result = await db.update(universities)
      .set({ logoUrl, stampUrl })
      .where(eq(universities.registrar, registrarAddr.toLowerCase()))
      .returning()

    await logAudit("registrar", registrarAddr.toLowerCase(), "UPDATED_SETTINGS", `Updated logo/stamp assets`)
    return c.json(result[0])
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})


// Platform stats
app.get("/api/stats/platform", async (c) => {
  try {
    const totalUnisResult = await db.select({ count: sql<number>`count(*)` }).from(universities)
    const activeUnisResult = await db.select({ count: sql<number>`count(*)` }).from(universities).where(eq(universities.isActive, true))
    const totalTranscriptsResult = await db.select({ count: sql<number>`count(*)` }).from(transcripts)
    const totalVerificationsResult = await db.select({ count: sql<number>`count(*)` }).from(verifications)

    return c.json({
      totalUniversities: Number(totalUnisResult[0]?.count || 0),
      activeUniversities: Number(activeUnisResult[0]?.count || 0),
      totalTranscripts: Number(totalTranscriptsResult[0]?.count || 0),
      totalVerifications: Number(totalVerificationsResult[0]?.count || 0),
    })
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// Universities
app.get("/api/universities", async (c) => {
  try {
    const list = await db.select().from(universities)
    return c.json(list.map(({ registrarEmail, ...u }) => u))
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

app.post("/api/universities/register-email", async (c) => {
  try {
    const { txHash, email } = await c.req.json()
    if (!txHash || !email) {
      return c.json({ error: "Missing required fields" }, 400)
    }
    const cleanHash = txHash.toLowerCase()
    const cleanEmail = email.toLowerCase()

    await db.insert(registrarEmails).values({
      txHash: cleanHash,
      email: cleanEmail,
    }).onConflictDoUpdate({
      target: registrarEmails.txHash,
      set: { email: cleanEmail }
    })

    return c.json({ success: true })
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// Governance / Recovery Requests
app.get("/api/governance/requests", async (c) => {
  try {
    const list = await db.select().from(governanceRequests).orderBy(sql`${governanceRequests.createdAt} DESC`)
    return c.json(list)
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

app.post("/api/governance/requests", async (c) => {
  try {
    const { type, universityId, contractAddr, currentValue, newValue } = await c.req.json()
    if (!type || (universityId === undefined || universityId === null || universityId === "") || !contractAddr || !currentValue || !newValue) {
      return c.json({ error: "Missing required fields" }, 400)
    }
    if (!isRegistrarForUniversity(currentUser(c), parseInt(universityId))) {
      return c.json({ error: "Forbidden: not a registrar of this university" }, 403)
    }

    const result = await db.insert(governanceRequests).values({
      type, // 'email' | 'wallet'
      universityId: parseInt(universityId),
      contractAddr: contractAddr.toLowerCase(),
      currentValue: currentValue.toLowerCase(),
      newValue: newValue.toLowerCase(),
      status: "pending",
      createdAt: new Date(),
    }).returning()

    await logAudit("registrar", contractAddr.toLowerCase(), "GOVERNANCE_REQUEST_SUBMITTED", `Requested ${type} change from ${currentValue} to ${newValue}`)
    return c.json(result[0])
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

app.post("/api/governance/requests/:id/approve", async (c) => {
  try {
    const id = parseInt(c.req.param("id"))
    const req = await db.query.governanceRequests.findFirst({
      where: eq(governanceRequests.id, id)
    })
    if (!req) return c.json({ error: "Request not found" }, 404)
    if (req.status !== "pending") return c.json({ error: "Request is already processed" }, 400)

    // Update request status
    await db.update(governanceRequests)
      .set({ status: "approved", actionAt: new Date() })
      .where(eq(governanceRequests.id, id))

    if (req.type === "email") {
      // For email change, we update the database
      await db.update(universities)
        .set({ registrarEmail: req.newValue.toLowerCase() })
        .where(eq(universities.universityId, req.universityId))

      await logAudit("admin", me(c), "APPROVED_EMAIL_CHANGE", `Approved email change to ${req.newValue} for university ID ${req.universityId}`)
    } else if (req.type === "wallet") {
      // For wallet change, we also update the universities registrar wallet in DB
      await db.update(universities)
        .set({ registrar: req.newValue.toLowerCase() })
        .where(eq(universities.universityId, req.universityId))

      await logAudit("admin", me(c), "APPROVED_WALLET_CHANGE", `Approved wallet change to ${req.newValue} for university ID ${req.universityId}`)
    }

    return c.json({ success: true })
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

app.post("/api/governance/requests/:id/reject", async (c) => {
  try {
    const id = parseInt(c.req.param("id"))
    const req = await db.query.governanceRequests.findFirst({
      where: eq(governanceRequests.id, id)
    })
    if (!req) return c.json({ error: "Request not found" }, 404)
    if (req.status !== "pending") return c.json({ error: "Request is already processed" }, 400)

    await db.update(governanceRequests)
      .set({ status: "rejected", actionAt: new Date() })
      .where(eq(governanceRequests.id, id))

    await logAudit("admin", me(c), "REJECTED_GOVERNANCE_CHANGE", `Rejected ${req.type} change to ${req.newValue} for university ID ${req.universityId}`)
    return c.json({ success: true })
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

app.get("/api/universities/:id", async (c) => {
  try {
    const id = parseInt(c.req.param("id"))
    const uni = await db.query.universities.findFirst({
      where: eq(universities.universityId, id)
    })
    if (!uni) return c.json({ error: "University not found" }, 404)
    const { registrarEmail, ...pub } = uni
    return c.json(pub)
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

app.get("/api/universities/by-address/:addr", async (c) => {
  try {
    const addr = c.req.param("addr").toLowerCase()
    const uni = await db.query.universities.findFirst({
      where: eq(universities.contractAddr, addr)
    })
    if (!uni) return c.json({ error: "Registry contract address not registered" }, 404)
    const { registrarEmail, ...pub } = uni
    return c.json(pub)
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

app.get("/api/universities/check-registrar/:addr", async (c) => {
  try {
    const addr = c.req.param("addr").toLowerCase()
    const uni = await db.query.universities.findFirst({
      where: eq(universities.registrar, addr)
    })

    if (uni) {
      return c.json({ isLinked: true, universityId: uni.universityId, name: uni.name })
    } else {
      return c.json({ isLinked: false })
    }
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// Transcripts
app.get("/api/transcripts/:recordId", async (c) => {
  try {
    const recordId = c.req.param("recordId")
    const tx = await db.query.transcripts.findFirst({
      where: eq(transcripts.recordId, recordId)
    })
    if (!tx) return c.json({ error: "Transcript record not found" }, 404)
    return c.json(tx)
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

app.get("/api/transcripts/by-student/:wallet", async (c) => {
  try {
    const wallet = c.req.param("wallet").toLowerCase()
    const u = currentUser(c)!
    let list = await transcriptsForWallet(wallet)
    if (wallet !== u.wallet.toLowerCase() && !u.isAdmin) {
      list = list.filter((t) => isRegistrarForRegistry(u, t.registryAddr)) // registrars see only their own institution's records
    }
    list.sort((a, b) => +new Date(b.issuedAt) - +new Date(a.issuedAt))
    return c.json(list)
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

app.get("/api/transcripts/by-registrar/:address", async (c) => {
  try {
    const address = c.req.param("address").toLowerCase()
    const list = await db.select().from(transcripts).where(eq(transcripts.issuer, address))
    return c.json(list)
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

app.get("/api/transcripts/by-registry/:addr", async (c) => {
  try {
    const addr = c.req.param("addr").toLowerCase()
    const list = await db.select().from(transcripts).where(eq(transcripts.registryAddr, addr))
    return c.json(list)
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// Student request a transcript (auto-delivers if exists, queues and alerts registrar if not)
app.post("/api/transcripts/request", async (c) => {
  try {
    const cleanWallet = me(c)

    // 1. Resolve student profile
    const student = await db.query.students.findFirst({
      where: eq(students.walletAddress, cleanWallet)
    })
    if (!student) {
      return c.json({ error: "Student profile not found. Please onboarding first." }, 404)
    }

    // 2. Check if active transcript exists
    const activeTx = (await transcriptsForWallet(cleanWallet))
      .filter((t) => t.status === "Active")
      .sort((a, b) => +new Date(b.issuedAt) - +new Date(a.issuedAt))[0]

    if (activeTx) {
      // Transcript exists -> retrieve metadata and auto-mail verification receipt
      const upload = await db.query.ipfsUploads.findFirst({
        where: eq(ipfsUploads.fileHash, activeTx.fileHash)
      })
      const metadataJson = (upload?.metadataJson || {}) as any

      if (transporter) {
        try {
          const frontendBase = process.env.FRONTEND_URL || "https://credaxis.app"
          const verifyUrl = `${frontendBase}/verify/${activeTx.recordId}?registry=${activeTx.registryAddr}`
          const messageHtml = `
            <h2 style="color: #6c5bf0; padding-bottom: 10px;">TRANSCRIPT SECURED</h2>
            <p>Hello <strong>${student.fullName}</strong>,</p>
            <p>Your university registrar has just uploaded and secured your official academic transcript metadata on IPFS.</p>
            <div class="details-box">
              <p><span class="label">Student Name:</span> <strong>${student.fullName}</strong></p>
              <p><span class="label">Student ID:</span> <strong>${student.studentId}</strong></p>
              <p><span class="label">Major:</span> <strong>${metadataJson?.major || 'N/A'}</strong></p>
              <p><span class="label">GPA:</span> <strong>${metadataJson?.gpa || 'N/A'}</strong></p>
            </div>
            <p>You can verify this credential instantly through the platform.</p>
            <div class="button-container">
              <a href="${verifyUrl}" class="button">View Transcript</a>
            </div>
          `;

          await transporter.sendMail({
            from: process.env.SMTP_FROM || process.env.SMTP_USER || process.env.GMAIL_USER,
            to: student.email,
            subject: "📜 CredAxis — Auto-Delivered Official Transcript Receipt",
            html: generateEmailTemplate("Official Transcript Receipt", messageHtml)
          })
          console.log(`[EMAIL] Auto-receipt sent to student`)
        } catch (emailErr: any) {
          console.error(`[REQUEST API] Failed to auto-mail transcript to student:`, emailErr.message)
        }
      }

      return c.json({ status: "sent", message: "Official transcript found! A verification receipt has been emailed to you." })
    }

    // Transcript does not exist -> resolve university registrar to record request queue
    const uni = await db.query.universities.findFirst({
      where: eq(universities.universityId, student.universityId)
    })

    const existingReq = await db.query.transcriptRequests.findFirst({
      where: and(
        eq(transcriptRequests.studentWallet, cleanWallet),
        eq(transcriptRequests.status, "pending")
      )
    })

    // Rate Limiting: Max 3 transcript generation requests per 6 months (Semester Quota)
    const sixMonthsAgo = new Date()
    sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6)

    const requestCount = await db.select({ count: sql`count(*)` })
      .from(transcriptRequests)
      .where(and(
        eq(transcriptRequests.studentWallet, cleanWallet),
        sql`${transcriptRequests.createdAt} > ${sixMonthsAgo.toISOString()}`
      ))

    const count = parseInt(requestCount[0].count as string) || 0
    if (count >= 3 && !existingReq) {
      return c.json({ error: "Semester quota exceeded: You have reached the maximum of 3 official transcript requests for this term. Please contact your registrar." }, 429)
    }

    if (!existingReq) {
      await db.insert(transcriptRequests).values({
        studentWallet: cleanWallet,
        studentName: student.fullName,
        studentId: student.studentId,
        email: student.email,
        universityId: student.universityId,
        status: "pending",
      })

      // Notify the registrar
      if (transporter && uni && uni.registrarEmail) {
        try {
          const frontendBase = process.env.FRONTEND_URL || "https://credaxis.app"
          const issueUrl = `${frontendBase}/issue?studentId=${encodeURIComponent(student.studentId)}`

          await transporter.sendMail({
            from: process.env.SMTP_FROM || process.env.SMTP_USER || process.env.GMAIL_USER,
            to: uni.registrarEmail,
            subject: `🔔 CredAxis — Transcript Request: ${student.fullName}`,
            html: `
              <div style="font-family: monospace; background: #0b0b0f; color: #fff; padding: 25px; border: 1px solid #333; max-width: 600px;">
                <h2 style="color: #eab308; border-bottom: 1px solid #222; padding-bottom: 10px;">PENDING TRANSCRIPT REQUEST</h2>
                <p>Hello Registrar,</p>
                <p>A student has requested their official transcript. Since they do not have an active transcript on-chain, please issue it.</p>
                <div style="background: #111; padding: 15px; border-radius: 4px; margin: 20px 0; border: 1px dashed #444;">
                  <p style="margin: 5px 0;"><strong>Student Name:</strong> ${student.fullName}</p>
                  <p style="margin: 5px 0;"><strong>Student ID:</strong> ${student.studentId}</p>
                  <p style="margin: 5px 0;"><strong>Email:</strong> ${student.email}</p>
                  <p style="margin: 5px 0; font-size: 11px;"><strong>Wallet:</strong> ${student.walletAddress}</p>
                </div>
                <div style="text-align: center; margin: 30px 0;">
                  <a href="${issueUrl}" style="background-color: #eab308; color: #000; padding: 12px 24px; text-decoration: none; border-radius: 4px; font-weight: bold; display: inline-block;">ISSUE TRANSCRIPT NOW</a>
                </div>
                <p style="font-size: 10px; color: #666; border-top: 1px solid #222; padding-top: 15px; margin-top: 20px;">
                  This is a secure institutional notification from the CredAxis on-chain protocol.
                </p>
              </div>
            `
          })
          console.log(`[REQUEST API] Notified registrar for student request`)
        } catch (emailErr: any) {
          console.error(`[REQUEST API] Failed to notify registrar:`, emailErr.message)
        }
      }
    }

    return c.json({ status: "requested", message: "Transcript request submitted to your university registrar." })
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// Get pending transcript requests for a registrar
app.get("/api/registrar/requests/:registrarAddress", async (c) => {
  try {
    const registrarAddress = c.req.param("registrarAddress").toLowerCase()
    const unis = currentUser(c)!.registrarOf.length
      ? await db.select().from(universities).where(inArray(universities.universityId, currentUser(c)!.registrarOf.map((r) => r.universityId)))
      : await db.select().from(universities).where(eq(universities.registrar, registrarAddress))
    if (!unis || unis.length === 0) {
      return c.json([])
    }
    const uniIds = unis.map(u => u.universityId)
    const list = await db.select().from(transcriptRequests)
      .where(and(
        inArray(transcriptRequests.universityId, uniIds),
        eq(transcriptRequests.status, "pending")
      ))
      .orderBy(sql`${transcriptRequests.createdAt} DESC`)
    return c.json(list)
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// Complete a student transcript request
app.put("/api/registrar/requests/:requestId/complete", async (c) => {
  try {
    const requestId = parseInt(c.req.param("requestId"))
    const reqRow = await db.query.transcriptRequests.findFirst({ where: eq(transcriptRequests.id, requestId) })
    if (!reqRow) return c.json({ error: "Request not found" }, 404)
    if (!isRegistrarForUniversity(currentUser(c), reqRow.universityId)) return c.json({ error: "Forbidden" }, 403)
    const result = await db.update(transcriptRequests)
      .set({ status: "completed" })
      .where(eq(transcriptRequests.id, requestId))
      .returning()
    return c.json({ success: true, request: result[0] })
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// 1. Register a new institution
app.post("/api/institutions/register", async (c) => {
  try {
    const body = await c.req.json()
    const name = body.name
    const email = currentUser(c)!.email || body.email
    const walletAddress = me(c)
    if (!name || !email) {
      return c.json({ error: "Missing required fields name or email" }, 400)
    }
    const cleanWallet = walletAddress.toLowerCase()
    const cleanEmail = email.toLowerCase()

    // Check if already registered
    const existing = await db.query.institutions.findFirst({
      where: and(
        sql`LOWER(${institutions.walletAddress}) = ${cleanWallet} OR LOWER(${institutions.email}) = ${cleanEmail}`
      )
    })
    if (existing) {
      return c.json({ error: "Institution with this email or wallet address is already registered." }, 400)
    }

    const result = await db.insert(institutions).values({
      name,
      email: cleanEmail,
      walletAddress: cleanWallet,
      status: "pending"
    }).returning()

    return c.json({ success: true, institution: result[0] })
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// 2. Resolve institution profile by wallet
app.get("/api/institutions/profile/:wallet", async (c) => {
  try {
    const wallet = c.req.param("wallet").toLowerCase()
    const result = await db.query.institutions.findFirst({
      where: eq(institutions.walletAddress, wallet)
    })
    if (!result) {
      return c.json({ status: "not_registered" })
    }
    return c.json(result)
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// 3. Get pending whitelisting requests
app.get("/api/institutions/pending", async (c) => {
  try {
    const result = await db.select().from(institutions).where(eq(institutions.status, "pending"))
    return c.json(result)
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// 4. Approve whitelist request
app.put("/api/institutions/:id/approve", async (c) => {
  try {
    const id = parseInt(c.req.param("id"))
    const actionBy = me(c)
    const result = await db.update(institutions)
      .set({
        status: "approved",
        actionAt: new Date(),
        actionBy: actionBy || "system"
      })
      .where(eq(institutions.id, id))
      .returning()
    return c.json({ success: true, institution: result[0] })
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// Reject whitelist request
app.put("/api/institutions/:id/reject", async (c) => {
  try {
    const id = parseInt(c.req.param("id"))
    const actionBy = me(c)
    const result = await db.update(institutions)
      .set({
        status: "rejected",
        actionAt: new Date(),
        actionBy: actionBy || "system"
      })
      .where(eq(institutions.id, id))
      .returning()
    return c.json({ success: true, institution: result[0] })
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// 5. Institution requests a student transcript (creates entry + sends email)
app.post("/api/institutions/requests", async (c) => {
  try {
    const { institutionId, studentName, studentId, studentEmail } = await c.req.json()
    if (!institutionId || !studentName || !studentId || !studentEmail) {
      return c.json({ error: "Missing required fields" }, 400)
    }

    const inst = await db.query.institutions.findFirst({
      where: eq(institutions.id, institutionId)
    })
    if (inst && inst.walletAddress.toLowerCase() !== me(c)) {
      return c.json({ error: "Forbidden: you do not control this institution" }, 403)
    }
    if (!inst || inst.status !== "approved") {
      return c.json({ error: "Unauthorized or unapproved institution" }, 403)
    }

    const result = await db.insert(institutionRequests).values({
      institutionId,
      studentName,
      studentId,
      studentEmail: studentEmail.toLowerCase(),
      status: "pending"
    }).returning()

    // Send email to student
    if (transporter) {
      try {
        const frontendBase = process.env.FRONTEND_URL || "https://credaxis.app"
        const consentUrl = `${frontendBase}/transcripts`

        await transporter.sendMail({
          from: process.env.SMTP_FROM || process.env.SMTP_USER || process.env.GMAIL_USER,
          to: studentEmail,
          subject: `🔒 CredAxis — Transcript Access Request from ${inst.name}`,
          html: `
            <div style="font-family: monospace; background: #0b0b0f; color: #fff; padding: 25px; border: 1px solid #333; max-width: 600px;">
              <h2 style="color: #6c5bf0; border-bottom: 1px solid #222; padding-bottom: 10px;">ACCESS REQUEST</h2>
              <p>Hello <strong>${studentName}</strong>,</p>
              <p><strong>${inst.name}</strong> is requesting access to view your verified official transcript and academic credentials on the CredAxis platform.</p>
              <div style="background: #111; padding: 15px; border-radius: 4px; margin: 20px 0; border: 1px dashed #444;">
                <p style="margin: 5px 0;"><strong>Requesting Org:</strong> ${inst.name}</p>
                <p style="margin: 5px 0;"><strong>Student Name:</strong> ${studentName}</p>
                <p style="margin: 5px 0;"><strong>Student ID:</strong> ${studentId}</p>
              </div>
              <div style="text-align: center; margin: 30px 0;">
                <a href="${consentUrl}" style="background-color: #6c5bf0; color: #fff; padding: 12px 24px; text-decoration: none; border-radius: 4px; font-weight: bold; display: inline-block;">MANAGE ACCESS PERMISSIONS</a>
              </div>
              <p style="font-size: 10px; color: #666; border-top: 1px solid #222; padding-top: 15px; margin-top: 20px;">
                You can approve or deny this request securely from your student dashboard.
              </p>
            </div>
          `
        })
        console.log(`[INST REQUEST] Sent release consent email to student`)
      } catch (emailErr: any) {
        console.error(`[INST REQUEST] Failed to send release consent email to student:`, emailErr.message)
      }
    }

    return c.json({ success: true, request: result[0] })
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// 6. Get requests made by an institution
app.get("/api/institutions/requests/:wallet", async (c) => {
  try {
    const wallet = c.req.param("wallet").toLowerCase()
    const inst = await db.query.institutions.findFirst({
      where: eq(institutions.walletAddress, wallet)
    })
    if (!inst) {
      return c.json([])
    }
    const list = await db.select().from(institutionRequests)
      .where(eq(institutionRequests.institutionId, inst.id))
      .orderBy(sql`${institutionRequests.createdAt} DESC`)
    return c.json(list)
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// 7. Get requests for a student
app.get("/api/student/institution-requests/:email", async (c) => {
  try {
    const email = c.req.param("email").toLowerCase()
    const list = await db.select({
      id: institutionRequests.id,
      studentName: institutionRequests.studentName,
      studentId: institutionRequests.studentId,
      studentEmail: institutionRequests.studentEmail,
      status: institutionRequests.status,
      recordId: institutionRequests.recordId,
      createdAt: institutionRequests.createdAt,
      institutionName: institutions.name,
      institutionEmail: institutions.email
    })
      .from(institutionRequests)
      .innerJoin(institutions, eq(institutionRequests.institutionId, institutions.id))
      .where(eq(institutionRequests.studentEmail, email))
      .orderBy(sql`${institutionRequests.createdAt} DESC`)
    return c.json(list)
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// 8. Approve student consent request
app.put("/api/student/institution-requests/:id/approve", async (c) => {
  try {
    const id = parseInt(c.req.param("id"))
    const { recordId } = await c.req.json()
    if (!recordId) {
      return c.json({ error: "Missing required recordId" }, 400)
    }
    const ir = await db.query.institutionRequests.findFirst({ where: eq(institutionRequests.id, id) })
    const u = currentUser(c)!
    if (!ir || !u.email || ir.studentEmail.toLowerCase() !== u.email) return c.json({ error: "Forbidden" }, 403)
    const tx = await db.query.transcripts.findFirst({ where: eq(transcripts.recordId, recordId) })
    const holder = tx ? await holderOf(tx) : null
    if (!holder || holder.walletAddress !== me(c)) return c.json({ error: "You can only share your own transcript" }, 403)
    const result = await db.update(institutionRequests)
      .set({
        status: "approved",
        recordId,
        actionAt: new Date()
      })
      .where(eq(institutionRequests.id, id))
      .returning()
    return c.json({ success: true, request: result[0] })
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// 9. Reject student consent request
app.put("/api/student/institution-requests/:id/reject", async (c) => {
  try {
    const id = parseInt(c.req.param("id"))
    const ir = await db.query.institutionRequests.findFirst({ where: eq(institutionRequests.id, id) })
    const u = currentUser(c)!
    if (!ir || !u.email || ir.studentEmail.toLowerCase() !== u.email) return c.json({ error: "Forbidden" }, 403)
    const result = await db.update(institutionRequests)
      .set({
        status: "rejected",
        actionAt: new Date()
      })
      .where(eq(institutionRequests.id, id))
      .returning()
    return c.json({ success: true, request: result[0] })
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// 10. Update institution profile (wallet & email updates)
app.put("/api/institutions/update-profile", async (c) => {
  try {
    const body = await c.req.json()
    const oldWallet = me(c)
    const { name, email, walletAddress } = body
    if (walletAddress && !currentUser(c)!.wallets.map((w) => w.toLowerCase()).includes(String(walletAddress).toLowerCase())) {
      return c.json({ error: "You can only move the profile to a wallet you control" }, 403)
    }
    if (!oldWallet || !name || !email || !walletAddress) {
      return c.json({ error: "Missing fields" }, 400)
    }
    const cleanOldWallet = oldWallet.toLowerCase()
    const cleanNewWallet = walletAddress.toLowerCase()
    const cleanEmail = email.toLowerCase()

    const inst = await db.query.institutions.findFirst({
      where: eq(institutions.walletAddress, cleanOldWallet)
    })
    if (!inst) {
      return c.json({ error: "Institution profile not found" }, 404)
    }

    // Check if new email or new wallet is taken by another record
    if (cleanNewWallet !== cleanOldWallet) {
      const dupWallet = await db.query.institutions.findFirst({
        where: eq(institutions.walletAddress, cleanNewWallet)
      })
      if (dupWallet) {
        return c.json({ error: "New wallet address is already registered by another institution." }, 400)
      }
    }
    if (cleanEmail !== inst.email) {
      const dupEmail = await db.query.institutions.findFirst({
        where: eq(institutions.email, cleanEmail)
      })
      if (dupEmail) {
        return c.json({ error: "New email is already registered by another institution." }, 400)
      }
    }

    const result = await db.update(institutions)
      .set({
        name,
        email: cleanEmail,
        walletAddress: cleanNewWallet,
        actionAt: new Date()
      })
      .where(eq(institutions.id, inst.id))
      .returning()

    return c.json({ success: true, institution: result[0] })
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// Access Hub
app.get("/api/access/by-student/:studentHash", async (c) => {
  try {
    const studentHash = c.req.param("studentHash").toLowerCase()
    const list = await db.select().from(accessGrants).where(eq(accessGrants.student, studentHash))
    return c.json(list)
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

app.get("/api/access/:recordId/:verifier", async (c) => {
  try {
    const recordId = c.req.param("recordId")
    const verifier = c.req.param("verifier").toLowerCase()
    const grant = await db.query.accessGrants.findFirst({
      where: and(
        eq(accessGrants.recordId, recordId),
        eq(accessGrants.verifier, verifier),
        eq(accessGrants.isActive, true)
      )
    })
    return c.json({ hasAccess: !!grant })
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// ─── IPFS Upload via Pinata ───
app.post("/api/ipfs/upload", async (c) => {
  try {
    const body = await c.req.json()
    const pinataJWT = process.env.PINATA_JWT
    if (!pinataJWT) return c.json({ error: "Pinata credentials not configured on server" }, 503)

    // Inputs are validated; nothing is invented when they are missing.
    const fileHash = String(body.fileHash || "").toLowerCase()
    if (!isBytes32(fileHash)) return c.json({ error: "fileHash must be the 0x-prefixed SHA-256 (32 bytes) of the transcript PDF" }, 400)
    if (!body.studentAddress || !isAddress(body.studentAddress)) return c.json({ error: "studentAddress must be a valid wallet address" }, 400)
    if (!body.registryAddress || !isAddress(body.registryAddress)) return c.json({ error: "registryAddress must be a valid registry address" }, 400)
    const registry = getAddress(body.registryAddress)
    if (!isRegistrarForRegistry(currentUser(c), registry)) return c.json({ error: "Forbidden: you are not a registrar of this registry" }, 403)
    const studentWallet = body.studentAddress.toLowerCase()
    const student = await db.query.students.findFirst({ where: eq(students.walletAddress, studentWallet) })
    if (!student || student.status !== "approved") return c.json({ error: "Student is not an approved student of this platform" }, 400)
    const uni = await db.query.universities.findFirst({ where: eq(universities.contractAddr, registry.toLowerCase()) })
    if (!uni || uni.universityId !== student.universityId) return c.json({ error: "Student does not belong to this institution" }, 400)
    const recordId = computeRecordId(registry, fileHash as Hex)
    if (await db.query.transcripts.findFirst({ where: eq(transcripts.recordId, recordId) })) {
      return c.json({ error: "This exact document is already registered", recordId }, 409)
    }

    // Per-record secret salt -> on-chain holder commitment (unlinkable across records without the salt).
    const salt = randomHex32()
    const commitment = holderCommitment(getAddress(studentWallet), salt)
    // Random public reference printed in the QR code (not derived from any identity).
    const reference = typeof body.tempRecordId === "string" && /^0x[0-9a-f]{32,64}$/i.test(body.tempRecordId) ? body.tempRecordId.toLowerCase() : randomHex32()

    const metadata = {
      schema: "btcvs/transcript-metadata/v1",
      reference,
      registry,
      chainId: CHAIN_ID,
      fileHash,
      student: { name: student.fullName, studentId: student.studentId },
      programme: { major: body.major || "", level: body.level || "", gradYear: body.gradYear || "", gpa: body.gpa || "" },
      courses: Array.isArray(body.courses) ? body.courses.slice(0, 200) : [],
      universityName: uni.name,
      issuedAt: new Date().toISOString(),
    }
    const envelope = encryptMetadata(reference, metadata)

    const pinataRes = await fetch(`${process.env.PINATA_API_URL || "https://api.pinata.cloud"}/pinning/pinJSONToIPFS`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${pinataJWT}` },
      body: JSON.stringify({
        pinataContent: envelope,
        // Pin metadata is visible in Pinata's dashboard and API: no personal data.
        pinataMetadata: { name: `btcvs-credential-${reference.slice(2, 14)}`, keyvalues: { platform: "BTCVS", schema: "v2-encrypted" } },
        pinataOptions: { cidVersion: 1 },
      }),
    })
    if (!pinataRes.ok) {
      console.error("Pinata API error:", await pinataRes.text())
      return c.json({ error: `Pinata upload failed: ${pinataRes.status}` }, 502)
    }
    const { IpfsHash: cid } = (await pinataRes.json()) as { IpfsHash: string }

    await db.insert(ipfsUploads).values({
      cid,
      fileHash,
      studentHash: commitment,
      universityName: uni.name,
      uploadedAt: new Date(),
      metadataJson: metadata, // plaintext kept only in the access-controlled database
      recordId: reference,
      studentWallet,
      holderSalt: salt,
      registryAddr: registry.toLowerCase(),
      encrypted: true,
    })
    await logAudit("registrar", me(c), "PINNED_ENCRYPTED_METADATA", `reference ${reference} cid ${cid}`)

    return c.json({ cid, fileHash, holderCommitment: commitment, reference, recordId, ipfsUrl: `ipfs://${cid}` })
  } catch (err: any) {
    console.error("IPFS upload error:", err)
    return c.json({ error: err.message }, 500)
  }
})

app.get("/api/ipfs/metadata/:cid", async (c) => {
  try {
    const cid = c.req.param("cid")
    const record = await db.query.ipfsUploads.findFirst({
      where: eq(ipfsUploads.cid, cid)
    })
    if (!record) return c.json({ error: "Metadata record not found" }, 404)
    const u = currentUser(c)!
    const allowed = u.isAdmin || record.studentWallet === u.wallet.toLowerCase() || isRegistrarForRegistry(u, record.registryAddr)
    if (!allowed) return c.json({ error: "Forbidden" }, 403)
    const { holderSalt, ...safe } = record
    return c.json(safe)
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// ─── STUDENT LIFECYCLE ENDPOINTS ───

// Student applies for onboarding or matches with whitelist
app.post("/api/students", async (c) => {
  try {
    const body = await c.req.json()
    const { fullName, studentId, universityId, department, faculty } = body
    const walletAddress = me(c)
    const email = currentUser(c)!.email || body.email
    if (!fullName || !studentId || (universityId === undefined || universityId === null || universityId === "") || !email) {
      return c.json({ error: "Missing required fields" }, 400)
    }

    const cleanWallet = walletAddress.toLowerCase()
    const cleanEmail = email.toLowerCase()

    // Check if student with this wallet already exists
    const existingWallet = await db.query.students.findFirst({
      where: eq(students.walletAddress, cleanWallet)
    })
    if (existingWallet) {
      return c.json({ error: "Wallet address already registered" }, 400)
    }

    // Check if there is an approved registrar whitelist record matching email or studentId (and has no wallet yet)
    const whitelisted = await db.query.students.findFirst({
      where: and(
        eq(students.universityId, universityId),
        sql`(${students.email} = ${cleanEmail} OR ${students.studentId} = ${studentId})`,
        sql`${students.walletAddress} IS NULL`
      )
    })

    if (whitelisted) {
      // Automatically merge and mark as approved
      await db.update(students)
        .set({
          walletAddress: cleanWallet,
          fullName, // update with real name
          studentId, // update with real student ID
          department,
          faculty,
          status: "approved",
          updatedAt: new Date(),
          actionAt: new Date(),
        })
        .where(eq(students.id, whitelisted.id))

      return c.json({ status: "approved", message: "Onboarding completed. Profile automatically approved via registrar whitelist." })
    }

    const approvalToken = "st_app_" + randomToken(24)

    // Otherwise, create a pending application
    await db.insert(students).values({
      walletAddress: cleanWallet,
      fullName,
      studentId,
      universityId,
      email: cleanEmail,
      department,
      faculty,
      status: "pending",
      approvalToken,
      createdAt: new Date(),
      updatedAt: new Date(),
    })

    // Send an email notification to the Admin/Registrar
    console.log(`[EMAIL NOTIFICATION] Preparing to send email for new student`);
    if (transporter) {
      try {
        const uni = await db.query.universities.findFirst({
          where: eq(universities.universityId, universityId)
        });

        const adminEmail = process.env.SMTP_USER || process.env.GMAIL_USER || "";
        const recipient = uni?.registrarEmail || adminEmail;

        const apiBase = process.env.FRONTEND_URL || "https://credaxis.app";
        const approveUrl = `${apiBase}/api/students/approve-via-token?token=${approvalToken}`;
        const rejectUrl = `${apiBase}/api/students/reject-via-token?token=${approvalToken}`;

        const messageHtml = `
          <p>Hello,</p>
          <p>A new student has submitted a profile verification request for your institution.</p>
          <div class="details-box">
            <p><span class="label">Name:</span> <strong>${fullName}</strong></p>
            <p><span class="label">Student ID:</span> <strong>${studentId}</strong></p>
            <p><span class="label">Email:</span> <strong><a href="mailto:${cleanEmail}" style="color: #3b82f6; text-decoration: none;">${cleanEmail}</a></strong></p>
            <p><span class="label">University:</span> <strong>${uni ? uni.name : "N/A"}</strong></p>
          </div>
          <p>Please review and accept or reject this application instantly using the buttons below, or log into the institutional portal.</p>
          <div class="button-container" style="display: flex; justify-content: center; gap: 20px;">
            <a href="${approveUrl}" class="button" style="background-color: #10b981; margin-right: 15px; color: #fff;">APPROVE APPLICATION</a>
            <a href="${rejectUrl}" class="button" style="background-color: #ef4444; color: #fff;">REJECT APPLICATION</a>
          </div>
        `;

        await transporter.sendMail({
          from: process.env.SMTP_FROM || adminEmail,
          to: recipient,
          replyTo: cleanEmail,
          subject: `New Student Verification Request - ${fullName}`,
          text: `A new student (${fullName}, ID: ${studentId}, Email: ${cleanEmail}) has submitted a profile verification request.\n\nPlease review and accept or reject the application in the admin portal.`,
          html: generateEmailTemplate("New Student Verification Request", messageHtml)
        });
        console.log(`[EMAIL] Notification sent successfully.`);
      } catch (err) {
        console.error(`[EMAIL] Failed to send notification:`, err);
      }
    } else {
      console.log(`[EMAIL] Transporter not configured. Skipping email.`);
    }

    return c.json({ status: "pending", message: "Application submitted. Awaiting registrar approval." })
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// ─── EMAIL ONE-CLICK APPROVAL ENDPOINTS ───

app.get("/api/students/approve-via-token", async (c) => {
  try {
    const token = c.req.query("token")
    if (!token) return c.html("<h3>Error: Missing token</h3>", 400)

    const studentRecord = await db.query.students.findFirst({
      where: eq(students.approvalToken, token)
    })

    if (!studentRecord) return c.html("<h3>Error: Invalid or expired token</h3>", 404)

    if (studentRecord.status !== "pending") {
      return c.html("<h3>This application has already been processed.</h3>", 400)
    }

    await db.update(students)
      .set({
        status: "approved",
        actionAt: new Date()
      })
      .where(eq(students.id, studentRecord.id))

    // Send approval email to student
    if (transporter) {
      const frontendBase = process.env.FRONTEND_URL || "https://credaxis.app"
      const loginUrl = `${frontendBase}/dashboard`

      const messageHtml = `
        <h2 style="color: #10b981; margin-top: 0;">APPLICATION APPROVED</h2>
        <p>Dear <strong>${studentRecord.fullName}</strong>,</p>
        <p>Your student registration has been successfully approved by the university registrar.</p>
        <p>You may now log into your dashboard to manage your digital identity and request official transcripts.</p>
        <div style="text-align: center; margin: 32px 0;">
          <a href="${loginUrl}" class="button" style="background-color: #10b981; color: #fff;">ACCESS DASHBOARD</a>
        </div>
      `
      await transporter.sendMail({
        from: process.env.SMTP_FROM || process.env.SMTP_USER || process.env.GMAIL_USER,
        to: studentRecord.email,
        subject: "✓ Student Profile Approved — CredAxis",
        html: generateEmailTemplate("Application Approved", messageHtml)
      })
    }

    const frontendBase = process.env.FRONTEND_URL || "https://credaxis.app"
    return c.redirect(`${frontendBase}/admin?status=student_approved`)
  } catch (err: any) {
    return c.html(`<h3>Error: ${err.message}</h3>`, 500)
  }
})

app.get("/api/students/reject-via-token", async (c) => {
  try {
    const token = c.req.query("token")
    if (!token) return c.html("<h3>Error: Missing token</h3>", 400)

    const studentRecord = await db.query.students.findFirst({
      where: eq(students.approvalToken, token)
    })

    if (!studentRecord) return c.html("<h3>Error: Invalid or expired token</h3>", 404)

    if (studentRecord.status !== "pending") {
      return c.html("<h3>This application has already been processed.</h3>", 400)
    }

    await db.update(students)
      .set({
        status: "rejected",
        actionAt: new Date()
      })
      .where(eq(students.id, studentRecord.id))

    // Send rejection email to student
    if (transporter) {
      const frontendBase = process.env.FRONTEND_URL || "https://credaxis.app"
      const messageHtml = `
        <h2 style="color: #ef4444; margin-top: 0;">APPLICATION REJECTED</h2>
        <p>Dear <strong>${studentRecord.fullName}</strong>,</p>
        <p>Your student registration request has been <strong>rejected</strong> by the university registrar.</p>
        <p>This typically occurs if your provided details (Name, Student ID, or Email) do not match the official institutional records.</p>
        <p>Please review your details and contact your university's administration office if you believe this is an error.</p>
        <div style="text-align: center; margin: 32px 0;">
          <a href="${frontendBase}/dashboard" class="button" style="background-color: #ef4444; color: #fff;">RETURN TO DASHBOARD</a>
        </div>
      `
      await transporter.sendMail({
        from: process.env.SMTP_FROM || process.env.SMTP_USER || process.env.GMAIL_USER,
        to: studentRecord.email,
        subject: "✕ Student Profile Rejected — CredAxis",
        html: generateEmailTemplate("Application Rejected", messageHtml)
      })
    }

    const frontendBase = process.env.FRONTEND_URL || "https://credaxis.app"
    return c.redirect(`${frontendBase}/admin?status=student_rejected`)
  } catch (err: any) {
    return c.html(`<h3>Error: ${err.message}</h3>`, 500)
  }
})

// Get student profile
app.get("/api/students/profile/:walletAddress", async (c) => {
  try {
    const walletAddress = c.req.param("walletAddress").toLowerCase()
    const profile = await db.query.students.findFirst({
      where: eq(students.walletAddress, walletAddress)
    })
    if (!profile) {
      return c.json({ error: "Profile not found" }, 404)
    }
    return c.json(profile)
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// Get student profile by email (used for Privy email-auth embedded wallet auto-bind flow)
app.get("/api/students/profile/by-email/:email", async (c) => {
  try {
    const email = c.req.param("email").toLowerCase()
    const profile = await db.query.students.findFirst({
      where: eq(students.email, email),
      orderBy: (students, { asc }) => [
        // Prefer records without a wallet (unbound whitelist entries)
        sql`CASE WHEN ${students.walletAddress} IS NULL THEN 0 ELSE 1 END`,
        asc(students.id)
      ]
    })
    if (!profile) {
      return c.json({ error: "Profile not found" }, 404)
    }
    return c.json(profile)
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// Self-bind wallet — student binds their own embedded wallet to a whitelisted record that has no wallet yet.
// Only allowed when the current walletAddress on the record is NULL (prevents overwriting existing bindings).
app.put("/api/students/:id/self-bind-wallet", async (c) => {
  try {
    const id = parseInt(c.req.param("id"))
    const u = currentUser(c)!
    // Both values come from the verified Privy identity token, never from the request body.
    if (!u.email) return c.json({ error: "Your login has no verified email address" }, 403)
    const cleanWallet = u.wallet.toLowerCase()
    const cleanEmail = u.email

    // Verify the record exists and belongs to this email
    const record = await db.query.students.findFirst({
      where: and(eq(students.id, id), eq(students.email, cleanEmail))
    })

    if (!record) {
      return c.json({ error: "Student record not found or email mismatch" }, 404)
    }

    // Guard: only bind if walletAddress is currently null
    if (record.walletAddress !== null) {
      return c.json({ error: "A wallet is already bound to this student profile" }, 409)
    }

    // Ensure the wallet isn't already used by another student
    const existingWallet = await db.query.students.findFirst({
      where: eq(students.walletAddress, cleanWallet)
    })
    if (existingWallet) {
      return c.json({ error: "Wallet address is already registered to another profile" }, 400)
    }

    await db.update(students)
      .set({
        walletAddress: cleanWallet,
        updatedAt: new Date(),
      })
      .where(eq(students.id, id))

    await logAudit("student", cleanWallet, "AUTO_WALLET_BOUND", `Privy embedded wallet auto-bound to student ID ${id} (email: ${cleanEmail})`)

    return c.json({ success: true, message: "Wallet successfully auto-bound to your student profile." })
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})


// Get student profile by ID, Name, Email, or Wallet Address (Case-insensitive)
app.get("/api/students/profile-by-id/:studentId", async (c) => {
  try {
    const studentId = c.req.param("studentId").trim().toLowerCase()
    const profile = await db.query.students.findFirst({
      where: sql`LOWER(${students.studentId}) = ${studentId}
                 OR LOWER(${students.email}) = ${studentId}
                 OR LOWER(${students.walletAddress}) = ${studentId}
                 OR LOWER(${students.fullName}) = ${studentId}`,
      orderBy: (students, { desc }) => [
        sql`CASE WHEN ${students.status} = 'approved' THEN 1 WHEN ${students.status} = 'pending' THEN 2 ELSE 3 END ASC`,
        desc(students.id)
      ]
    })
    if (!profile || !isRegistrarForUniversity(currentUser(c), profile.universityId)) {
      return c.json({ error: "Profile not found" }, 404)
    }
    return c.json(profile)
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// Search for students by any matching query parameter (Name, Email, ID, Wallet)
app.get("/api/students/search", async (c) => {
  try {
    const q = c.req.query("q")?.trim().toLowerCase()
    if (!q) {
      return c.json([])
    }
    const cleanQ = `%${q.replace(/[%_\\]/g, "")}%`
    const u = currentUser(c)!
    const scope = u.isAdmin ? sql`TRUE` : inArray(students.universityId, u.registrarOf.map((r) => r.universityId).concat(-1))
    const list = await db.select().from(students)
      .where(and(scope, sql`(LOWER(${students.fullName}) LIKE ${cleanQ}
                 OR LOWER(${students.email}) LIKE ${cleanQ}
                 OR LOWER(${students.studentId}) LIKE ${cleanQ}
                 OR LOWER(${students.walletAddress}) LIKE ${cleanQ})`))
      .limit(50)
      .orderBy(
        sql`CASE WHEN ${students.status} = 'approved' THEN 1 WHEN ${students.status} = 'pending' THEN 2 ELSE 3 END ASC`,
        sql`${students.id} DESC`
      )
    return c.json(list)
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// ─── REGISTRAR DASHBOARD ENDPOINTS ───

// Get all students under a registrar's university
app.get("/api/registrar/students/:registrarAddress", async (c) => {
  try {
    const registrarAddress = c.req.param("registrarAddress").toLowerCase()

    // A registrar may be assigned to multiple universities (e.g. from script redeployments)
    const unis = currentUser(c)!.registrarOf.length
      ? await db.select().from(universities).where(inArray(universities.universityId, currentUser(c)!.registrarOf.map((r) => r.universityId)))
      : await db.select().from(universities).where(eq(universities.registrar, registrarAddress))

    if (!unis || unis.length === 0) {
      return c.json({ error: "Registrar not registered with any university" }, 404)
    }

    const uniIds = unis.map(u => u.universityId)

    const list = await db.select().from(students)
      .where(inArray(students.universityId, uniIds))

    return c.json(list)
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// Registrar binds a wallet address to a whitelisted student
app.put("/api/students/:id/bind-wallet", async (c) => {
  try {
    const studentIdStr = c.req.param("id")
    const { walletAddress } = await c.req.json()
    const registrarAddress = me(c)
    if (!walletAddress || !isAddress(walletAddress)) {
      return c.json({ error: "Missing or invalid walletAddress" }, 400)
    }

    const uni = await registrarUniversity(c)
    if (!uni) {
      return c.json({ error: "Registrar university not found" }, 403)
    }

    const existingWallet = await db.query.students.findFirst({
      where: eq(students.walletAddress, walletAddress.toLowerCase())
    })
    if (existingWallet) {
      return c.json({ error: "Wallet address already bound to a student" }, 400)
    }

    await db.update(students)
      .set({
        walletAddress: walletAddress.toLowerCase(),
        updatedAt: new Date(),
      })
      .where(and(
        eq(students.id, parseInt(studentIdStr)),
        eq(students.universityId, uni.universityId)
      ))

    return c.json({ success: true, message: "Wallet successfully bound to student profile." })
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

app.put("/api/students/:id", async (c) => {
  try {
    const id = parseInt(c.req.param("id"))
    const { fullName, email, walletAddress } = await c.req.json()
    const target = await db.query.students.findFirst({ where: eq(students.id, id) })
    if (!target) return c.json({ error: "Student not found" }, 404)
    if (!isRegistrarForUniversity(currentUser(c), target.universityId)) return c.json({ error: "Forbidden" }, 403)
    if (walletAddress && !isAddress(walletAddress)) return c.json({ error: "Invalid walletAddress" }, 400)

    const updateData: any = {}
    if (fullName) updateData.fullName = fullName
    if (email) updateData.email = email.toLowerCase()

    if (walletAddress !== undefined) {
      const cleanWallet = walletAddress ? walletAddress.toLowerCase() : null
      if (cleanWallet) {
        // Check uniqueness excluding current student
        const existing = await db.query.students.findFirst({
          where: and(
            eq(students.walletAddress, cleanWallet),
            sql`id != ${id}`
          )
        })
        if (existing) {
          return c.json({ error: "Wallet address is already registered to another profile" }, 400)
        }
      }
      updateData.walletAddress = cleanWallet
    }

    updateData.updatedAt = new Date()

    const result = await db.update(students)
      .set(updateData)
      .where(eq(students.id, id))
      .returning()

    await logAudit("registrar", me(c), "EDITED_STUDENT_DETAILS", `Updated student ID ${id} details: Name: ${fullName}, Email: ${email}, Wallet: ${walletAddress}`)
    return c.json(result[0])
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// Registrar updates student approval status
app.put("/api/students/:walletAddress/status", async (c) => {
  try {
    const walletAddress = c.req.param("walletAddress").toLowerCase()
    const { status } = await c.req.json()
    if (!status || !["approved", "rejected"].includes(status)) {
      return c.json({ error: "Invalid status value" }, 400)
    }
    const registrarAddress = me(c)
    const student0 = await db.query.students.findFirst({ where: eq(students.walletAddress, walletAddress) })
    const uni = student0 && isRegistrarForUniversity(currentUser(c), student0.universityId)
      ? await db.query.universities.findFirst({ where: eq(universities.universityId, student0.universityId) })
      : undefined
    if (!uni) {
      return c.json({ error: "Registrar university not found" }, 403)
    }

    const student = await db.query.students.findFirst({
      where: eq(students.walletAddress, walletAddress)
    })
    if (!student) {
      return c.json({ error: "Student profile not found" }, 404)
    }

    if (student.universityId !== uni.universityId) {
      return c.json({ error: "Unauthorized: student is registered to another university" }, 403)
    }

    await db.update(students)
      .set({
        status,
        actionAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(students.walletAddress, walletAddress))

    // Send email notification to the student about their status change
    if (transporter && student.email) {
      try {
        const frontendBase = process.env.FRONTEND_URL || "https://credaxis.app"
        const loginUrl = `${frontendBase}/dashboard`

        let messageHtml = ""
        let subject = ""

        if (status === "approved") {
          subject = "✓ Student Profile Approved — CredAxis"
          messageHtml = `
            <h2 style="color: #10b981; margin-top: 0;">APPLICATION APPROVED</h2>
            <p>Dear <strong>${student.fullName}</strong>,</p>
            <p>Your student registration has been successfully approved by the university registrar.</p>
            <p>You may now log into your dashboard to manage your digital identity and request official transcripts.</p>
            <div style="text-align: center; margin: 32px 0;">
              <a href="${loginUrl}" class="button" style="background-color: #10b981; color: #fff;">ACCESS DASHBOARD</a>
            </div>
          `
        } else if (status === "rejected") {
          subject = "✕ Student Profile Rejected — CredAxis"
          messageHtml = `
            <h2 style="color: #ef4444; margin-top: 0;">APPLICATION REJECTED</h2>
            <p>Dear <strong>${student.fullName}</strong>,</p>
            <p>Your student registration request has been <strong>rejected</strong> by the university registrar.</p>
            <p>This typically occurs if your provided details (Name, Student ID, or Email) do not match the official institutional records.</p>
            <p>Please review your details and contact your university's administration office if you believe this is an error.</p>
            <div style="text-align: center; margin: 32px 0;">
              <a href="${loginUrl}" class="button" style="background-color: #ef4444; color: #fff;">RETURN TO DASHBOARD</a>
            </div>
          `
        }

        if (messageHtml) {
          await transporter.sendMail({
            from: process.env.SMTP_FROM || process.env.SMTP_USER || process.env.GMAIL_USER,
            to: student.email,
            subject,
            html: generateEmailTemplate(`Application ${status.charAt(0).toUpperCase() + status.slice(1)}`, messageHtml)
          })
          console.log(`[EMAIL] ${status} notification sent to student`)
        }
      } catch (emailErr) {
        console.error("[EMAIL] Failed to send student status notification:", emailErr)
      }
    }

    return c.json({ status, message: `Student status updated to ${status}` })
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// Registrar CSV bulk upload / whitelist
app.post("/api/students/bulk", async (c) => {
  try {
    const { studentsList } = await c.req.json()
    const registrarAddress = me(c)
    if (!studentsList || !Array.isArray(studentsList) || studentsList.length > 5000) {
      return c.json({ error: "Missing required fields" }, 400)
    }

    const uni = await registrarUniversity(c)
    if (!uni) {
      return c.json({ error: "Registrar university not found" }, 403)
    }

    const results = []
    for (const s of studentsList) {
      const { fullName, studentId, email, department, faculty } = s
      if (!fullName || !studentId || !email) continue

      const cleanEmail = email.toLowerCase()

      // Check if already exists in this university by email or student ID
      const existing = await db.query.students.findFirst({
        where: and(
          eq(students.universityId, uni.universityId),
          sql`(${students.email} = ${cleanEmail} OR ${students.studentId} = ${studentId})`
        )
      })

      if (existing) {
        if (!existing.walletAddress) {
          // If no wallet is bound yet, update details and mark as approved
          await db.update(students)
            .set({
              fullName,
              studentId,
              department,
              faculty,
              status: "approved",
              updatedAt: new Date(),
            })
            .where(eq(students.id, existing.id))
          results.push({ email: cleanEmail, status: "updated_whitelist" })
        } else {
          results.push({ email: cleanEmail, status: "already_registered" })
        }
      } else {
        // Create a pre-approved whitelist record
        await db.insert(students).values({
          fullName,
          studentId,
          email: cleanEmail,
          department,
          faculty,
          universityId: uni.universityId,
          status: "approved",
          createdAt: new Date(),
          updatedAt: new Date(),
        })
        results.push({ email: cleanEmail, status: "whitelisted" })
      }
    }

    return c.json({ success: true, processed: results.length, details: results })
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// ─── ADMIN SYSTEM LOGS ENDPOINT ───

app.get("/api/logs", async (c) => {
  try {
    const unis = await db.select().from(universities).orderBy(sql`deployed_at DESC`).limit(20)
    const txs = await db.select().from(transcripts).orderBy(sql`issued_at DESC`).limit(20)
    const history = await db.select().from(transcriptStatusHistory).orderBy(sql`changed_at DESC`).limit(20)

    const logs = [
      ...unis.map(u => ({
        type: "university_registered",
        description: `University "${u.name}" registered (ID: ${u.universityId})`,
        operator: u.registrar,
        timestamp: u.deployedAt,
        txHash: u.txHash,
      })),
      ...txs.map(t => ({
        type: "transcript_issued",
        description: `Transcript record ${t.recordId.slice(0, 10)}... issued for student hash ${t.studentHash.slice(0, 10)}...`,
        operator: t.issuer,
        timestamp: t.issuedAt,
        txHash: t.txHash,
      })),
      ...history.map(h => ({
        type: "status_changed",
        description: `Transcript ${h.recordId?.slice(0, 10)}... status updated from ${h.oldStatus} to ${h.newStatus}: ${h.reason || 'No reason specified'}`,
        operator: "Registrar",
        timestamp: h.changedAt,
        txHash: h.txHash,
      }))
    ]

    logs.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())

    return c.json(logs.slice(0, 50))
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// ─── PUBLIC LOOKUP & PRIVACY ACCESS APIs ───

// Public verify API
app.get("/api/public/verify", async (c) => {
  try {
    const recordId = c.req.query("recordId")?.trim()
    const studentId = c.req.query("studentId")?.trim()
    const token = c.req.query("token")?.trim()

    if (!recordId && !studentId) {
      return c.json({ error: "Provide recordId or studentId parameter", code: "MISSING_PARAMS" }, 400)
    }

    let tx: any = null
    let queryByRecordId = false

    if (recordId) {
      queryByRecordId = true
      tx = await db.query.transcripts.findFirst({
        where: sql`LOWER(${transcripts.recordId}) = LOWER(${recordId})`
      })

      if (!tx) {
        // Look up by tempRecordId in ipfsUploads table
        const upload = await db.query.ipfsUploads.findFirst({
          where: sql`LOWER(${ipfsUploads.recordId}) = LOWER(${recordId}) OR LOWER(${ipfsUploads.metadataJson}->>'tempRecordId') = LOWER(${recordId})`
        })
        if (upload) {
          tx = await db.query.transcripts.findFirst({
            where: eq(transcripts.fileHash, upload.fileHash)
          })
          if (!tx) {
            return c.json({ error: "This credential has been prepared but not yet registered on-chain.", code: "NOT_YET_REGISTERED", verified: false }, 404)
          }
        }
      }
    } else if (studentId) {
      const student = await db.query.students.findFirst({
        where: sql`LOWER(${students.studentId}) = ${studentId.toLowerCase()}`
      })
      if (student && student.walletAddress) {
        tx = (await transcriptsForWallet(student.walletAddress)).sort((a, b) => +new Date(b.issuedAt) - +new Date(a.issuedAt))[0] || null
      }
    }

    if (!tx) {
      return c.json({ error: "Transcript record not found in the registry.", code: "NOT_FOUND" }, 404)
    }

    // Check Token authorization
    let isAuthorized = false
    let authorizedBy = ""
    let tokenErrorCode = ""

    // Rule: If anyone scans QR code / accesses by recordId, we show full results.
    // Otherwise (searched by student index/ID), it requires student-approved token access.
    if (queryByRecordId) {
      isAuthorized = true
      authorizedBy = "Direct QR Code / Record ID Link"
    } else if (token) {
      // 1. Check if token is in publicAccessRequests and approved
      const pRequest = await db.query.publicAccessRequests.findFirst({
        where: and(
          eq(publicAccessRequests.recordId, tx.recordId),
          eq(publicAccessRequests.token, token),
          eq(publicAccessRequests.status, "approved")
        )
      })

      if (pRequest) {
        if (!pRequest.expiresAt || new Date(pRequest.expiresAt).getTime() > Date.now()) {
          isAuthorized = true
          authorizedBy = `Public Approval Request (${pRequest.requesterEmail})`
        } else {
          tokenErrorCode = "EXPIRED_TOKEN"
        }
      } else {
        // 2. Check if token is a valid, active institutional verifier token
        const iToken = await db.query.issuedTokens.findFirst({
          where: and(
            eq(issuedTokens.token, token),
            eq(issuedTokens.isActive, true)
          )
        })

        if (iToken) {
          if (!iToken.expiresAt || new Date(iToken.expiresAt).getTime() > Date.now()) {
            isAuthorized = true
            authorizedBy = `Institutional API Key (${iToken.institutionName})`
          } else {
            tokenErrorCode = "EXPIRED_TOKEN"
          }
        } else {
          tokenErrorCode = "INVALID_TOKEN"
        }
      }
    }

    // Explicitly reject if a token was provided but failed validation
    if (!isAuthorized && token && tokenErrorCode) {
      return c.json({ error: "The provided access token is invalid or expired.", code: tokenErrorCode }, 403)
    }

    // Resolve university details (always public)
    const uni = await db.query.universities.findFirst({
      where: eq(universities.universityId, tx.universityId || 0)
    })

    // Authoritative check against the blockchain. The database is only an index; if it disagrees with the
    // chain, or the chain cannot be reached, the credential is NOT reported as verified.
    const onChain = await readRecordOnChain(getAddress(tx.registryAddr), tx.recordId as Hex)
    const idMatches = computeRecordId(getAddress(tx.registryAddr), tx.fileHash as Hex) === tx.recordId.toLowerCase()
    const cidMatches = !!onChain && onChain.cidHash.toLowerCase() === keccak256(toBytes(tx.metadataCid)).toLowerCase()
    const chain = onChain
      ? { reachable: true, status: onChain.status, issuedAt: onChain.issuedAt, revokedAt: onChain.revokedAt, supersededBy: onChain.status === "Superseded" ? onChain.supersededBy : null, recordIdMatchesDocument: idMatches, metadataMatches: cidMatches }
      : { reachable: false }
    const verified = !!onChain && onChain.status === "Active" && idMatches && cidMatches
    const verdict = !onChain ? "CHAIN_UNAVAILABLE" : verified ? "VERIFIED" : onChain.status === "None" ? "NOT_FOUND_ON_CHAIN" : onChain.status === "Active" ? "INTEGRITY_MISMATCH" : onChain.status.toUpperCase()

    if (!isAuthorized) {
      // Hide student privacy details, return basic verify state
      return c.json({
        transcript: {
          recordId: tx.recordId,
          registryAddr: tx.registryAddr,
          issuedAt: tx.issuedAt,
          status: onChain ? onChain.status : tx.status
        },
        verified, verdict, chain,
        university: uni ? {
          name: uni.name,
          logoUrl: uni.logoUrl,
          contractAddr: uni.contractAddr
        } : null,
        requestAccessRequired: true
      })
    }

    // Resolve student details (name and student ID only; no email or wallet)
    const holder = await holderOf(tx)
    const studentDetails = holder ? { fullName: holder.fullName, studentId: holder.studentId } : null
    // Transcript content for an authorised viewer (QR on the holder's own document, or a holder-approved link)
    const upload = await db.query.ipfsUploads.findFirst({ where: eq(ipfsUploads.fileHash, tx.fileHash.toLowerCase()) })
    const metadata = upload?.metadataJson ?? null

    return c.json({
      transcript: { ...tx, status: onChain ? onChain.status : tx.status },
      verified, verdict, chain,
      student: studentDetails,
      metadata,
      university: uni ? {
        name: uni.name,
        contractAddr: uni.contractAddr,
        logoUrl: uni.logoUrl,
        stampUrl: uni.stampUrl
      } : null,
      authorizedBy
    })

  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// Request access API (verifier submits request)
// Landing-page contact form. Forwards the message to the team inbox with Reply-To set to the visitor.
app.post("/api/contact", async (c) => {
  if (!contactTransport || !contactConfig) {
    return c.json({ error: "The contact form is not available right now. Email us instead." }, 503)
  }
  let body: unknown
  try {
    body = await c.req.json()
  } catch {
    return c.json({ error: "Send the form fields as JSON." }, 400)
  }
  // Bots fill the hidden field. Answer as if it worked so they learn nothing, and send nothing.
  if (isSpam(body)) return c.json({ ok: true })

  const parsed = parseContact(body)
  if (!parsed.ok) return c.json({ error: parsed.error }, 400)

  try {
    const site = process.env.FRONTEND_URL || c.req.header("origin") || "unknown"
    await contactTransport.sendMail(buildContactEmail(parsed.value, contactConfig, site))
    return c.json({ ok: true })
  } catch (err) {
    console.error("[CONTACT] Sending failed:", err instanceof Error ? err.message : err)
    return c.json({ error: "Your message wasn't sent. Try again in a minute, or email us." }, 502)
  }
})

app.post("/api/public/request-access", async (c) => {
  try {
    const { recordId, requesterName, requesterOrg, requesterEmail } = await c.req.json()

    if (!recordId || !requesterName || !requesterOrg || !requesterEmail) {
      return c.json({ error: "Missing required fields" }, 400)
    }

    const tx = await db.query.transcripts.findFirst({
      where: eq(transcripts.recordId, recordId)
    })
    if (!tx) {
      return c.json({ error: "Transcript record not found" }, 404)
    }

    // Find student details
    const studentDetails: any = await holderOf(tx)

    if (!studentDetails) {
      return c.json({ error: "Student profile not found for this transcript" }, 404)
    }

    const token = "req_" + randomToken(24)

    await db.insert(publicAccessRequests).values({
      recordId,
      requesterName,
      requesterOrg,
      requesterEmail,
      token,
      status: "pending"
    })

    if (transporter) {
      const apiBase = process.env.FRONTEND_URL || "https://credaxis.app"
      const approveUrl = `${apiBase}/api/public/access-requests/approve?token=${token}`
      const rejectUrl = `${apiBase}/api/public/access-requests/reject?token=${token}`

      const messageHtml = `
        <h2 style="color: #6c5bf0; padding-bottom: 10px;">TRANSCRIPT ACCESS REQUEST</h2>
        <p>Hello <strong>${studentDetails.fullName}</strong>,</p>
        <p>An external verifier has requested permission to verify your official academic transcript on-chain.</p>
        <div class="details-box">
          <p><span class="label">Requester:</span> <strong>${requesterName}</strong></p>
          <p><span class="label">Organization:</span> <strong>${requesterOrg}</strong></p>
          <p><span class="label">Email:</span> <strong><a href="mailto:${requesterEmail}" style="color: #3b82f6; text-decoration: none;">${requesterEmail}</a></strong></p>
          <p><span class="label">Record Hash:</span> <strong>${recordId}</strong></p>
        </div>
        <p>To protect your privacy, this verifier cannot see your GPA, major, or grades unless you approve.</p>
        <div class="button-container" style="display: flex; justify-content: center; gap: 20px;">
          <a href="${approveUrl}" class="button" style="background-color: #10b981; margin-right: 15px;">APPROVE ACCESS</a>
          <a href="${rejectUrl}" class="button" style="background-color: #ef4444; color: #fff;">REJECT ACCESS</a>
        </div>
        <p style="font-size: 10px; color: #71717a; border-top: 1px solid #27272a; padding-top: 15px; margin-top: 20px;">
          This access request token is unique. Approving gives access for 30 days. You can revoke it anytime.
        </p>
      `;

      await transporter.sendMail({
        from: process.env.SMTP_FROM || process.env.SMTP_USER || process.env.GMAIL_USER,
        to: studentDetails.email,
        replyTo: requesterEmail,
        subject: "🔒 CredAxis — Access Request to Verify your Transcript",
        html: generateEmailTemplate("Transcript Access Request", messageHtml)
      })
    }

    return c.json({ success: true, message: "Verification request sent to student email." })
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// Access approve endpoint (student clicks approve link in email)
app.get("/api/public/access-requests/approve", async (c) => {
  try {
    const token = c.req.query("token")

    if (!token) return c.html("<h3>Error: Missing request token</h3>", 400)

    const request = await db.query.publicAccessRequests.findFirst({
      where: eq(publicAccessRequests.token, token)
    })

    if (!request) return c.html("<h3>Error: Access request not found</h3>", 404)

    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) // 30 days

    await db.update(publicAccessRequests)
      .set({
        status: "approved",
        expiresAt
      })
      .where(eq(publicAccessRequests.token, token))

    const tx = await db.query.transcripts.findFirst({
      where: eq(transcripts.recordId, request.recordId)
    })

    // Email verifier
    if (transporter && tx) {
      const frontendBase = process.env.FRONTEND_URL || "https://credaxis.app"
      const accessUrl = `${frontendBase}/verify/${request.recordId}?token=${token}&registry=${tx.registryAddr}`

      await transporter.sendMail({
        from: process.env.SMTP_FROM || process.env.SMTP_USER || process.env.GMAIL_USER,
        to: request.requesterEmail,
        subject: "✓ Access Granted — CredAxis Transcript Verification",
        html: generateEmailTemplate("Access Granted", `
          <h2 style="color: #10b981; margin-top: 0;">ACCESS GRANTED</h2>
          <p>Dear <strong>${request.requesterName}</strong>,</p>
          <p>Your request to verify the academic transcript record on-chain has been <strong>approved</strong> by the student.</p>
          <p>You can access the full verified transcript details using the unique link below. This link will be active for 30 days.</p>
          <div class="button-container">
            <a href="${accessUrl}" class="button">VIEW VERIFIED TRANSCRIPT</a>
          </div>
          <div class="details-box" style="margin-top: 30px;">
            <p><span class="label">Record ID:</span> <strong>${request.recordId}</strong></p>
          </div>
        `)
      })
    }

    const frontendBase = process.env.FRONTEND_URL || "https://credaxis.app"
    return c.redirect(`${frontendBase}/dashboard?status=access_granted`)
  } catch (err: any) {
    return c.html(`<h3>Error: ${err.message}</h3>`, 500)
  }
})

// Access reject endpoint (student clicks reject link in email)
app.get("/api/public/access-requests/reject", async (c) => {
  try {
    const token = c.req.query("token")

    if (!token) return c.html("<h3>Error: Missing request token</h3>", 400)

    await db.update(publicAccessRequests)
      .set({
        status: "rejected"
      })
      .where(eq(publicAccessRequests.token, token))

    const frontendBase = process.env.FRONTEND_URL || "https://credaxis.app"
    return c.redirect(`${frontendBase}/dashboard?status=access_denied`)
  } catch (err: any) {
    return c.html(`<h3>Error: ${err.message}</h3>`, 500)
  }
})

// ─── VERIFIER INSTITUTIONAL TOKENS APIs (ADMIN/REGISTRAR ONLY) ───

// Issue a long-lived institutional API token
app.post("/api/tokens/issue", async (c) => {
  try {
    const { institutionName, expiresDays, issuerAddress, role } = await c.req.json()

    if (!institutionName) {
      return c.json({ error: "Institution Name is required" }, 400)
    }

    const token = "ct_" + randomToken(24)
    const expiresAt = expiresDays ? new Date(Date.now() + Number(expiresDays) * 24 * 60 * 60 * 1000) : null

    await db.insert(issuedTokens).values({
      token,
      institutionName,
      issuerAddress: issuerAddress || "0x",
      role: role || "registrar",
      expiresAt,
      isActive: true
    })

    await logAudit(role || "registrar", issuerAddress || "0x", "issue_token", `Issued verifier token to ${institutionName}`)

    return c.json({
      success: true,
      token,
      institutionName,
      expiresAt: expiresAt ? expiresAt.toISOString() : null
    })
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// Get all tokens issued by current user or all tokens if admin
app.get("/api/tokens", async (c) => {
  try {
    const issuerAddress = c.req.query("issuerAddress")?.toLowerCase()
    const role = c.req.query("role")

    let list
    if (role === "admin") {
      list = await db.select().from(issuedTokens).orderBy(sql`${issuedTokens.createdAt} DESC`)
    } else if (issuerAddress) {
      list = await db.select().from(issuedTokens)
        .where(eq(issuedTokens.issuerAddress, issuerAddress))
        .orderBy(sql`${issuedTokens.createdAt} DESC`)
    } else {
      list = await db.select().from(issuedTokens).orderBy(sql`${issuedTokens.createdAt} DESC`)
    }

    return c.json(list)
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// Revoke/delete a verifier token
app.delete("/api/tokens/:id", async (c) => {
  try {
    const id = parseInt(c.req.param("id"))
    const operator = c.req.query("operator") || "0x"

    await db.update(issuedTokens)
      .set({ isActive: false })
      .where(eq(issuedTokens.id, id))

    await logAudit("system", operator, "revoke_token", `Revoked verifier token ID: ${id}`)

    return c.json({ success: true, message: "Token revoked successfully" })
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// Email verified transcript directly
app.post("/api/public/email-transcript", async (c) => {
  try {
    const { to, recordId, registryAddress, studentName, studentId, gpa, major, gradYear, fileHash, universityName, courses } = await c.req.json()

    if (!to || !recordId || !studentName) {
      return c.json({ error: "Missing required email recipient details" }, 400)
    }

    if (!transporter) {
      return c.json({ error: "Email transporter is not configured on the server." }, 500)
    }

    const frontendBase = process.env.FRONTEND_URL || "https://credaxis.app"
    const verifyUrl = `${frontendBase}/verify/${recordId}?registry=${registryAddress || ''}`

    await transporter.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER || process.env.GMAIL_USER,
      to,
      subject: `📜 CredAxis Verified Transcript — ${studentName}`,
      html: `
        <div style="font-family: monospace; border: 1px solid #333; padding: 25px; max-width: 600px; background-color: #0b0b0f; color: #fff; border-radius: 8px;">
          <h2 style="color: #6c5bf0; border-bottom: 1px solid #222; padding-bottom: 12px; margin-top: 0;">📜 CREDAXIS VERIFICATION RECEIPT</h2>
          <p>An official academic credential transcript has been successfully verified on-chain via the CredAxis protocol.</p>
          <table style="width: 100%; border-collapse: collapse; margin: 25px 0;">
            <tr style="border-bottom: 1px solid #222;"><td style="padding: 8px; color: #888; width: 40%;">Institution:</td><td style="padding: 8px; font-weight: bold; color: #fff;">${universityName || 'Accredited University'}</td></tr>
            <tr style="border-bottom: 1px solid #222;"><td style="padding: 8px; color: #888;">Student Name:</td><td style="padding: 8px; color: #fff;">${studentName}</td></tr>
            <tr style="border-bottom: 1px solid #222;"><td style="padding: 8px; color: #888;">Student ID:</td><td style="padding: 8px; color: #fff;">${studentId}</td></tr>
            <tr style="border-bottom: 1px solid #222;"><td style="padding: 8px; color: #888;">Degree Program:</td><td style="padding: 8px; color: #fff;">${major}</td></tr>
            <tr style="border-bottom: 1px solid #222;"><td style="padding: 8px; color: #888;">Cumulative GPA:</td><td style="padding: 8px; font-weight: bold; color: #10b981;">${gpa ? parseFloat(gpa).toFixed(2) : '0.00'} / 4.00</td></tr>
            <tr style="border-bottom: 1px solid #222;"><td style="padding: 8px; color: #888;">Graduation Year:</td><td style="padding: 8px; color: #fff;">${gradYear}</td></tr>
            <tr style="border-bottom: 1px solid #222;"><td style="padding: 8px; color: #888;">Transcript Record Hash:</td><td style="padding: 8px; font-size: 11px; word-break: break-all; color: #6c5bf0;">${recordId}</td></tr>
            <tr style="border-bottom: 1px solid #222;"><td style="padding: 8px; color: #888;">PDF SHA-256 Checksum:</td><td style="padding: 8px; font-size: 11px; word-break: break-all; color: #a3e635;">${fileHash}</td></tr>
          </table>
          ${courses && courses.length > 0 ? `
          <h3 style="color: #6c5bf0; border-bottom: 1px solid #222; padding-bottom: 8px; margin-top: 30px; font-size: 14px;">ACADEMIC RECORD</h3>
          <table style="width: 100%; border-collapse: collapse; margin-top: 15px; font-size: 12px; text-align: left;">
            <tr style="background-color: #1a1a24; border-bottom: 1px solid #333;">
              <th style="padding: 8px; color: #888;">Code</th>
              <th style="padding: 8px; color: #888;">Course Name</th>
              <th style="padding: 8px; color: #888;">Credits</th>
              <th style="padding: 8px; color: #888;">Grade</th>
            </tr>
            ${courses.map((c: any) => `
            <tr style="border-bottom: 1px solid #222;">
              <td style="padding: 8px; color: #fff;">${c.code}</td>
              <td style="padding: 8px; color: #ccc;">${c.name}</td>
              <td style="padding: 8px; color: #888;">${c.credits}</td>
              <td style="padding: 8px; font-weight: bold; color: #10b981;">${c.grade}</td>
            </tr>
            `).join('')}
          </table>
          ` : ''}
          <div style="text-align: center; margin-top: 30px;">
            <a href="${verifyUrl}" style="background-color: #6c5bf0; color: #fff; padding: 12px 24px; text-decoration: none; border-radius: 4px; font-weight: bold; display: inline-block;">Verify Authenticity On-Chain</a>
          </div>
          <p style="font-size: 10px; color: #666; border-top: 1px solid #222; padding-top: 15px; margin-top: 30px;">
            This verification audit receipt is cryptographically tied to the transaction logs of the university registry contract.
          </p>
        </div>
      `
    })

    return c.json({ success: true, message: "Verified transcript details emailed successfully!" })
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// ─── TEST EMAIL ENDPOINT ───
app.post("/api/test-email", async (c) => {
  try {
    const { to } = await c.req.json()
    if (!transporter) {
      return c.json({ error: "Email transporter is not configured on the server." }, 500)
    }

    const info = await transporter.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER || process.env.GMAIL_USER,
      to: to || process.env.SMTP_USER || process.env.GMAIL_USER,
      subject: "Test Email from CredAxis System",
      text: "If you are reading this, the email configuration is fully working and perfectly aligned with the architecture!",
    });

    return c.json({ success: true, message: "Test email sent successfully", messageId: info.messageId })
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// ─── COHORT CODES ───
app.post("/api/cohort-codes", async (c) => {
  try {
    const { cohortName, maxUses } = await c.req.json()
    const registrarAddress = me(c)
    if (!cohortName) {
      return c.json({ error: "Missing required fields" }, 400)
    }

    const uni = await registrarUniversity(c)

    if (!uni) {
      return c.json({ error: "Registrar not found" }, 404)
    }

    // Generate random code (e.g. CA-XYZ123)
    const randomStr = randomToken(6).replace(/[^A-Za-z0-9]/g, "").slice(0, 8).toUpperCase()
    const code = `CA-${randomStr}`

    const result = await db.insert(cohortCodes).values({
      code,
      registrarAddress: registrarAddress.toLowerCase(),
      universityId: uni.universityId,
      cohortName,
      maxUses: maxUses || null,
      currentUses: 0,
      isActive: true
    }).returning()

    return c.json({ success: true, code: result[0] })
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

app.get("/api/cohort-codes/:registrarAddress", async (c) => {
  try {
    const registrarAddress = c.req.param("registrarAddress").toLowerCase()
    const codes = await db.select().from(cohortCodes).where(eq(cohortCodes.registrarAddress, registrarAddress)).orderBy(sql`${cohortCodes.createdAt} DESC`)
    return c.json(codes)
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// Student Cohort Signup
app.post("/api/students/cohort-signup", async (c) => {
  try {
    const body = await c.req.json()
    const { fullName, studentId, department, faculty, cohortCode } = body
    const walletAddress = me(c)
    const email = currentUser(c)!.email || body.email
    if (!fullName || !studentId || !email || !cohortCode) {
      return c.json({ error: "Missing required fields" }, 400)
    }

    const codeRecord = await db.query.cohortCodes.findFirst({
      where: and(eq(cohortCodes.code, cohortCode), eq(cohortCodes.isActive, true))
    })

    if (!codeRecord) {
      return c.json({ error: "Invalid or inactive cohort code" }, 400)
    }

    if (codeRecord.maxUses && codeRecord.currentUses >= codeRecord.maxUses) {
      return c.json({ error: "Cohort code limit reached" }, 400)
    }

    const cleanWallet = walletAddress ? walletAddress.toLowerCase() : null
    const cleanEmail = email.toLowerCase()

    // Create student as APPROVED directly
    const result = await db.insert(students).values({
      fullName,
      studentId,
      email: cleanEmail,
      walletAddress: cleanWallet,
      department,
      faculty,
      universityId: codeRecord.universityId,
      status: "approved", // Fast track approval via cohort code
      actionAt: new Date()
    }).returning()

    // Increment code usage
    await db.update(cohortCodes)
      .set({ currentUses: codeRecord.currentUses + 1 })
      .where(eq(cohortCodes.id, codeRecord.id))

    return c.json({ success: true, student: result[0] })
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// ─── REGISTRAR OTP ───
app.post("/api/registrar/otp/request", async (c) => {
  try {
    // The code goes only to the email on file for one of the caller's own universities.
    const u = currentUser(c)!
    const unis = await db.select().from(universities).where(inArray(universities.universityId, u.registrarOf.map((r) => r.universityId).concat(-1)))
    const target = unis.find((x) => x.registrarEmail)
    if (!target?.registrarEmail) return c.json({ error: "No registrar email is on file for your university." }, 404)
    if (!transporter) return c.json({ error: "Email is not configured on this server" }, 503)
    const otp = generateOtp()
    const expiresAt = new Date(Date.now() + 10 * 60_000)
    await db.update(registrarOtps).set({ isUsed: true }).where(and(eq(registrarOtps.registrarAddress, me(c)), eq(registrarOtps.isUsed, false)))
    await db.insert(registrarOtps).values({ email: target.registrarEmail, otpHash: hashOtp(otp), registrarAddress: me(c), expiresAt })
    await transporter.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER || process.env.GMAIL_USER,
      to: target.registrarEmail,
      subject: "BTCVS registrar verification code",
      html: `<h2>Your verification code is: ${otp}</h2><p>It expires in 10 minutes and can be used once. If you did not request it, ignore this email.</p>`,
    })
    const [user, domain] = target.registrarEmail.split("@")
    return c.json({ success: true, sentTo: `${user.slice(0, 2)}***@${domain}` })
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

app.post("/api/registrar/otp/verify-and-approve", async (c) => {
  try {
    const { otp, targetWalletAddresses } = await c.req.json()
    if (!/^\d{6}$/.test(String(otp || "")) || !Array.isArray(targetWalletAddresses) || !targetWalletAddresses.length || targetWalletAddresses.length > 500) {
      return c.json({ error: "Provide a 6-digit code and 1-500 wallet addresses" }, 400)
    }
    const rec = await db.query.registrarOtps.findFirst({
      where: and(eq(registrarOtps.registrarAddress, me(c)), eq(registrarOtps.isUsed, false)),
      orderBy: (o, { desc }) => [desc(o.createdAt)],
    })
    if (!rec || new Date() > rec.expiresAt) return c.json({ error: "No valid code. Request a new one." }, 400)
    if (rec.attempts >= 5) {
      await db.update(registrarOtps).set({ isUsed: true }).where(eq(registrarOtps.id, rec.id))
      return c.json({ error: "Too many wrong attempts. Request a new code." }, 429)
    }
    if (!otpMatches(String(otp), rec.otpHash)) {
      await db.update(registrarOtps).set({ attempts: rec.attempts + 1 }).where(eq(registrarOtps.id, rec.id))
      return c.json({ error: "Invalid code" }, 400)
    }
    await db.update(registrarOtps).set({ isUsed: true }).where(eq(registrarOtps.id, rec.id))

    // Approve only students of the caller's own universities.
    const u = currentUser(c)!
    const allowedUnis = u.registrarOf.map((r) => r.universityId)
    const wallets = targetWalletAddresses.map((w: string) => String(w).toLowerCase()).filter((w: string) => isAddress(w))
    const result = await db.update(students)
      .set({ status: "approved", actionAt: new Date(), updatedAt: new Date() })
      .where(and(inArray(students.walletAddress, wallets), inArray(students.universityId, allowedUnis.concat(-1))))
      .returning({ id: students.id })
    await logAudit("registrar", me(c), "OTP_BULK_APPROVE", `Approved ${result.length} of ${wallets.length} requested students`)
    return c.json({ success: true, processed: result.length, requested: wallets.length })
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// ─── Student-controlled sharing (off-chain consent; replaces v1 on-chain grantAccess) ───
app.post("/api/access/share", async (c) => {
  try {
    const { recordId, recipientName, recipientOrg, recipientEmail, days } = await c.req.json()
    const tx = await db.query.transcripts.findFirst({ where: eq(transcripts.recordId, String(recordId || "").toLowerCase()) })
    if (!tx) return c.json({ error: "Transcript not found" }, 404)
    const holder = await holderOf(tx)
    if (!holder || holder.walletAddress !== me(c)) return c.json({ error: "You can only share your own transcript" }, 403)
    const d = Math.min(Math.max(parseInt(days) || 30, 1), 365)
    const token = "shr_" + randomToken(24)
    const [row] = await db.insert(publicAccessRequests).values({
      recordId: tx.recordId,
      requesterName: String(recipientName || "Shared link").slice(0, 120),
      requesterOrg: String(recipientOrg || "-").slice(0, 120),
      requesterEmail: String(recipientEmail || "-").slice(0, 200),
      status: "approved",
      token,
      expiresAt: new Date(Date.now() + d * 86_400_000),
    }).returning()
    await logAudit("student", me(c), "SHARED_TRANSCRIPT", `record ${tx.recordId} for ${d} days`)
    const base = process.env.FRONTEND_URL || "http://localhost:3000"
    return c.json({ id: row.id, token, expiresAt: row.expiresAt, url: `${base}/verify/${tx.recordId}?registry=${tx.registryAddr}&token=${token}` })
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

app.get("/api/access/share/:recordId", async (c) => {
  try {
    const tx = await db.query.transcripts.findFirst({ where: eq(transcripts.recordId, c.req.param("recordId").toLowerCase()) })
    if (!tx) return c.json([], 200)
    const holder = await holderOf(tx)
    if (!holder || holder.walletAddress !== me(c)) return c.json({ error: "Forbidden" }, 403)
    const rows = await db.select().from(publicAccessRequests).where(eq(publicAccessRequests.recordId, tx.recordId))
    return c.json(rows.map(({ token, ...r }) => ({ ...r, tokenPreview: token.slice(0, 8) + "…" })))
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

app.delete("/api/access/share/:id", async (c) => {
  try {
    const row = await db.query.publicAccessRequests.findFirst({ where: eq(publicAccessRequests.id, parseInt(c.req.param("id"))) })
    if (!row) return c.json({ error: "Not found" }, 404)
    const tx = await db.query.transcripts.findFirst({ where: eq(transcripts.recordId, row.recordId) })
    const holder = tx ? await holderOf(tx) : null
    if (!holder || holder.walletAddress !== me(c)) return c.json({ error: "Forbidden" }, 403)
    await db.update(publicAccessRequests).set({ status: "rejected", expiresAt: new Date() }).where(eq(publicAccessRequests.id, row.id))
    return c.json({ success: true })
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

// ─── Indexer sync (serverless) ───
// On Vercel nothing runs between requests, so the chain is indexed on demand: an external scheduler calls
// /sync every minute with INDEXER_SYNC_SECRET, and the frontend calls /poke after each confirmed transaction.
const SYNC_MAX_CHUNKS = Math.max(1, Number(process.env.INDEXER_SYNC_MAX_CHUNKS || 5))

app.post("/api/indexer/sync", async (c) => {
  try {
    return c.json(await syncOnce(SYNC_MAX_CHUNKS))
  } catch (err: any) {
    console.error("[INDEXER] sync failed:", err)
    return c.json({ error: err.message }, 500)
  }
})

app.post("/api/indexer/poke", async (c) => {
  try {
    const r = await syncOnce(1)
    return c.json(r.status === "synced" ? { status: r.status, caughtUp: r.caughtUp } : { status: r.status })
  } catch (err: any) {
    console.error("[INDEXER] poke failed:", err)
    return c.json({ error: "Indexer sync failed" }, 500)
  }
})

// Refuse to start if any route lacks an explicit access policy.
assertEveryRouteHasPolicy(app)

// Vercel imports this module and serves the default export as a function (VERCEL=1 is set there).
// Everywhere else (local dev, a VM) run a persistent server with the background indexer loop.
export default app

if (!process.env.VERCEL) {
  const port = Number(process.env.PORT || 3001)
  serve({
    fetch: app.fetch,
    port,
  })
  console.log(`BTCVS API v${VERSION} on http://localhost:${port} (chain ${CHAIN_ID})`)

  startIndexer().catch((err: any) => {
    console.error("Failed to start indexing agent service on start:", err)
  })
}
