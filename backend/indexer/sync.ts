/**
 * BTCVS v2 indexer: mirrors on-chain events into PostgreSQL for fast queries.
 * The database is an index, never the source of truth: public verification re-reads the chain (see index.ts).
 *
 * Events: UniversityDeployed (factory), TranscriptRegistered / TranscriptRevoked / TranscriptSuperseded,
 * BatchAnchored, RoleGranted / RoleRevoked (REGISTRAR_ROLE only, mirrored into registry_registrars).
 */
import "../lib/env.js"
import { getAbiItem, type Address } from "viem"
import { publicClient, registryAbi, factoryAbi, FACTORY_ADDRESS, START_BLOCK, CHAIN_ID, REGISTRAR_ROLE } from "../lib/chain.js"
import { db } from "../db/connection.js"
import { universities, transcripts, transcriptStatusHistory, indexerState, registrarEmails, students, ipfsUploads, registryRegistrars, systemAuditLogs } from "../db/schema.js"
import { eq } from "drizzle-orm"
import { fileURLToPath } from "url"
import nodemailer, { type Transporter } from "nodemailer"
import { generateEmailTemplate } from "../utils/email.js"

const __filename = fileURLToPath(import.meta.url)

let transporter: Transporter | null = null
const smtpUser = process.env.SMTP_USER || process.env.GMAIL_USER
const smtpPass = (process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD || "").replace(/\s/g, "")
if (process.env.SMTP_HOST && smtpUser && smtpPass) {
  const port = Number(process.env.SMTP_PORT || 587)
  transporter = nodemailer.createTransport({ host: process.env.SMTP_HOST, port, secure: port === 465, auth: { user: smtpUser, pass: smtpPass } })
} else if (process.env.GMAIL_USER && smtpPass) {
  transporter = nodemailer.createTransport({ service: "gmail", auth: { user: process.env.GMAIL_USER, pass: smtpPass } })
}

const ev = (name: string) => getAbiItem({ abi: registryAbi as any, name }) as any
const CHUNK = BigInt(process.env.INDEXER_CHUNK || "2000")
const CONFIRMATIONS = BigInt(process.env.INDEXER_CONFIRMATIONS || "3")

/** A database handle inside `db.transaction`: one range is indexed atomically together with its checkpoint. */
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/** A holder email to send once the range that produced it has been committed. */
interface PendingNotice { recordId: string; fileHash: string; registryAddr: string; uniName: string }

async function notifyHolder(recordId: string, fileHash: string, registryAddr: string, uniName: string) {
  if (!transporter) return
  const up = await db.query.ipfsUploads.findFirst({ where: eq(ipfsUploads.fileHash, fileHash) })
  if (!up?.studentWallet) return
  const s = await db.query.students.findFirst({ where: eq(students.walletAddress, up.studentWallet) })
  if (!s) return
  const base = process.env.FRONTEND_URL || "http://localhost:3000"
  const html = `
    <h2 style="color:#6c5bf0">TRANSCRIPT REGISTERED</h2>
    <p>Hello <strong>${s.fullName}</strong>,</p>
    <p>Your academic transcript has been registered by <strong>${uniName}</strong>.</p>
    <p>Anyone holding your transcript PDF can now confirm it is authentic, and you control who sees its details.</p>
    <div class="button-container"><a href="${base}/verify/${recordId}?registry=${registryAddr}" class="button">View transcript</a></div>`
  await transporter.sendMail({
    from: process.env.SMTP_FROM || smtpUser,
    to: s.email,
    subject: "BTCVS: your transcript has been registered",
    html: generateEmailTemplate("Transcript Registered", html),
  })
}

async function processRange(tx: Tx, fromBlock: bigint, toBlock: bigint): Promise<PendingNotice[]> {
  const notices: PendingNotice[] = []
  // 1. New institution registries
  if (FACTORY_ADDRESS) {
    const deployed = await publicClient.getLogs({ address: FACTORY_ADDRESS, event: getAbiItem({ abi: factoryAbi, name: "UniversityDeployed" }), fromBlock, toBlock })
    for (const log of deployed) {
      const { universityId, proxyAddress, universityName, registrar, timestamp } = log.args
      if (universityId === undefined || !proxyAddress || !registrar || !universityName) continue
      const emailMap = await tx.query.registrarEmails.findFirst({ where: eq(registrarEmails.txHash, log.transactionHash.toLowerCase()) })
      await tx.insert(universities).values({
        universityId: Number(universityId),
        name: universityName,
        contractAddr: proxyAddress.toLowerCase(),
        registrar: registrar.toLowerCase(),
        registrarEmail: emailMap?.email ?? null,
        deployedAt: new Date(Number(timestamp) * 1000),
        isActive: true,
        txHash: log.transactionHash,
        blockNumber: log.blockNumber,
      }).onConflictDoUpdate({ target: universities.universityId, set: { contractAddr: proxyAddress.toLowerCase(), registrar: registrar.toLowerCase(), isActive: true } })
      await tx.insert(registryRegistrars).values({ registryAddr: proxyAddress.toLowerCase(), account: registrar.toLowerCase(), active: true })
        .onConflictDoUpdate({ target: [registryRegistrars.registryAddr, registryRegistrars.account], set: { active: true, updatedAt: new Date() } })
      console.log(`[INDEXER] registry ${universityName} at ${proxyAddress}`)
    }
    const statusLogs = await publicClient.getLogs({ address: FACTORY_ADDRESS, event: getAbiItem({ abi: factoryAbi, name: "UniversityStatusChanged" }), fromBlock, toBlock })
    for (const log of statusLogs) {
      if (log.args.universityId === undefined) continue
      await tx.update(universities).set({ isActive: !!log.args.isActive }).where(eq(universities.universityId, Number(log.args.universityId)))
    }
  }

  const regs = await tx.select({ contractAddr: universities.contractAddr, universityId: universities.universityId, name: universities.name }).from(universities)
  if (!regs.length) return notices
  const addresses = regs.map((r) => r.contractAddr as Address)
  const byAddr = new Map(regs.map((r) => [r.contractAddr, r]))

  // 2. Registrations
  const registered = await publicClient.getLogs({ address: addresses, event: ev("TranscriptRegistered"), fromBlock, toBlock })
  for (const log of registered as any[]) {
    const { recordId, fileHash, holderCommitment, metadataCID, registrar } = log.args
    const registryAddr = log.address.toLowerCase()
    const block = await publicClient.getBlock({ blockNumber: log.blockNumber })
    const inserted = await tx.insert(transcripts).values({
      recordId: recordId.toLowerCase(),
      studentHash: holderCommitment.toLowerCase(),
      metadataCid: metadataCID,
      fileHash: fileHash.toLowerCase(),
      issuer: registrar.toLowerCase(),
      registryAddr,
      universityId: byAddr.get(registryAddr)?.universityId ?? null,
      issuedAt: new Date(Number(block.timestamp) * 1000),
      status: "Active",
      txHash: log.transactionHash,
      blockNumber: log.blockNumber,
    }).onConflictDoNothing().returning({ id: transcripts.id })
    if (inserted.length) {
      notices.push({ recordId: recordId.toLowerCase(), fileHash: fileHash.toLowerCase(), registryAddr, uniName: byAddr.get(registryAddr)?.name || "your university" })
    }
  }

  // 3. Revocations and supersessions
  const revoked = await publicClient.getLogs({ address: addresses, event: ev("TranscriptRevoked"), fromBlock, toBlock })
  for (const log of revoked as any[]) {
    const id = log.args.recordId.toLowerCase()
    await tx.update(transcripts).set({ status: "Revoked" }).where(eq(transcripts.recordId, id))
    await tx.insert(transcriptStatusHistory).values({ recordId: id, oldStatus: "Active", newStatus: "Revoked", reason: log.args.reason || "", changedAt: new Date(), txHash: log.transactionHash })
  }
  const superseded = await publicClient.getLogs({ address: addresses, event: ev("TranscriptSuperseded"), fromBlock, toBlock })
  for (const log of superseded as any[]) {
    const oldId = log.args.oldRecordId.toLowerCase()
    await tx.update(transcripts).set({ status: "Superseded", supersededBy: log.args.newRecordId.toLowerCase() }).where(eq(transcripts.recordId, oldId))
    await tx.insert(transcriptStatusHistory).values({ recordId: oldId, oldStatus: "Active", newStatus: "Superseded", reason: log.args.reason || "", changedAt: new Date(), txHash: log.transactionHash })
  }

  // 4. Batch anchors (recorded for audit; leaves are verified with proofs, not indexed individually)
  const batches = await publicClient.getLogs({ address: addresses, event: ev("BatchAnchored"), fromBlock, toBlock })
  for (const log of batches as any[]) {
    await tx.insert(systemAuditLogs).values({ actorType: "chain", actorAddress: log.args.registrar.toLowerCase(), action: "BATCH_ANCHORED", details: `registry ${log.address} root ${log.args.root} leaves ${log.args.leafCount} manifest ${log.args.manifestCID}` })
  }

  // 5. Registrar role mirror
  for (const [name, active] of [["RoleGranted", true], ["RoleRevoked", false]] as const) {
    const logs = await publicClient.getLogs({ address: addresses, event: ev(name), args: { role: REGISTRAR_ROLE }, fromBlock, toBlock })
    for (const log of logs as any[]) {
      await tx.insert(registryRegistrars).values({ registryAddr: log.address.toLowerCase(), account: log.args.account.toLowerCase(), active })
        .onConflictDoUpdate({ target: [registryRegistrars.registryAddr, registryRegistrars.account], set: { active, updatedAt: new Date() } })
    }
  }
  return notices
}

export type SyncResult =
  | { status: "disabled" } // FACTORY_ADDRESS not configured
  | { status: "busy" } // another invocation holds the checkpoint row
  | { status: "synced"; fromBlock: string; toBlock: string; head: string; chunks: number; caughtUp: boolean }

/** Creates the checkpoint row on first run; a no-op afterwards. */
async function ensureCheckpoint() {
  const initial = START_BLOCK > 0n ? START_BLOCK - 1n : 0n
  await db.insert(indexerState).values({ chainId: CHAIN_ID, lastBlock: initial, updatedAt: new Date() }).onConflictDoNothing()
}

/**
 * Indexes at most one chunk of confirmed blocks. The checkpoint row is locked with FOR UPDATE SKIP LOCKED inside
 * the transaction, so concurrent callers (cron pinger, frontend pokes, local loop) never index the same range twice,
 * and the events of a range are committed together with the checkpoint or not at all.
 * Transaction-scoped locking also works through transaction-mode poolers such as Neon's pgbouncer endpoint.
 */
async function syncChunk(safeHead: bigint): Promise<{ from: bigint; to: bigint; notices: PendingNotice[] } | "busy" | "idle"> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(indexerState).where(eq(indexerState.chainId, CHAIN_ID)).for("update", { skipLocked: true })
    if (!row) return "busy"
    const from = row.lastBlock + 1n
    if (from > safeHead) return "idle"
    const to = from + CHUNK - 1n > safeHead ? safeHead : from + CHUNK - 1n
    const notices = await processRange(tx, from, to)
    await tx.update(indexerState).set({ lastBlock: to, updatedAt: new Date() }).where(eq(indexerState.chainId, CHAIN_ID))
    return { from, to, notices }
  })
}

/**
 * Runs up to `maxChunks` chunks, stopping early once caught up or after `budgetMs`. Holder emails are sent (and
 * awaited) only after their range is committed, so a serverless function does not freeze before they go out.
 */
export async function syncOnce(maxChunks = 1, budgetMs = 20_000): Promise<SyncResult> {
  if (!FACTORY_ADDRESS) return { status: "disabled" }
  await ensureCheckpoint()
  const started = Date.now()
  const head = await publicClient.getBlockNumber()
  const safeHead = head > CONFIRMATIONS ? head - CONFIRMATIONS : head
  let first: bigint | null = null
  let last: bigint | null = null
  let chunks = 0
  let caughtUp = false
  while (chunks < maxChunks && Date.now() - started < budgetMs) {
    const r = await syncChunk(safeHead)
    if (r === "busy") {
      if (chunks === 0) return { status: "busy" }
      break
    }
    if (r === "idle") {
      caughtUp = true
      break
    }
    chunks++
    first ??= r.from
    last = r.to
    if (r.to >= safeHead) caughtUp = true
    const sent = await Promise.allSettled(r.notices.map((n) => notifyHolder(n.recordId, n.fileHash, n.registryAddr, n.uniName)))
    for (const s of sent) if (s.status === "rejected") console.error("[INDEXER EMAIL]", (s.reason as Error)?.message)
    if (caughtUp) break
  }
  if (chunks) console.log(`[INDEXER] chain ${CHAIN_ID}: indexed blocks ${first}-${last} (${chunks} chunk(s))`)
  return { status: "synced", fromBlock: String(first ?? safeHead), toBlock: String(last ?? safeHead), head: String(head), chunks, caughtUp }
}

/** Long-running polling loop for a persistent server (local development, a VM). Not used on Vercel. */
export async function startIndexer() {
  if (!FACTORY_ADDRESS) {
    console.warn("[INDEXER] FACTORY_ADDRESS not set: indexer not started.")
    return
  }
  console.log(`[INDEXER] chain ${CHAIN_ID}, factory ${FACTORY_ADDRESS}`)

  const loop = async () => {
    try {
      const r = await syncOnce(1)
      setTimeout(loop, r.status === "synced" && !r.caughtUp ? 1000 : 6000)
    } catch (e) {
      console.error("[INDEXER] error, retrying in 15 s:", (e as Error).message)
      setTimeout(loop, 15000)
    }
  }
  loop()
}

if (process.argv[1] === __filename) startIndexer().catch(console.error)
