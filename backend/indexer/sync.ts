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
import { eq, and } from "drizzle-orm"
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

async function processRange(fromBlock: bigint, toBlock: bigint) {
  // 1. New institution registries
  if (FACTORY_ADDRESS) {
    const deployed = await publicClient.getLogs({ address: FACTORY_ADDRESS, event: getAbiItem({ abi: factoryAbi, name: "UniversityDeployed" }), fromBlock, toBlock })
    for (const log of deployed) {
      const { universityId, proxyAddress, universityName, registrar, timestamp } = log.args
      if (universityId === undefined || !proxyAddress || !registrar || !universityName) continue
      const emailMap = await db.query.registrarEmails.findFirst({ where: eq(registrarEmails.txHash, log.transactionHash.toLowerCase()) })
      await db.insert(universities).values({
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
      await db.insert(registryRegistrars).values({ registryAddr: proxyAddress.toLowerCase(), account: registrar.toLowerCase(), active: true })
        .onConflictDoUpdate({ target: [registryRegistrars.registryAddr, registryRegistrars.account], set: { active: true, updatedAt: new Date() } })
      console.log(`[INDEXER] registry ${universityName} at ${proxyAddress}`)
    }
    const statusLogs = await publicClient.getLogs({ address: FACTORY_ADDRESS, event: getAbiItem({ abi: factoryAbi, name: "UniversityStatusChanged" }), fromBlock, toBlock })
    for (const log of statusLogs) {
      if (log.args.universityId === undefined) continue
      await db.update(universities).set({ isActive: !!log.args.isActive }).where(eq(universities.universityId, Number(log.args.universityId)))
    }
  }

  const regs = await db.select({ contractAddr: universities.contractAddr, universityId: universities.universityId, name: universities.name }).from(universities)
  if (!regs.length) return
  const addresses = regs.map((r) => r.contractAddr as Address)
  const byAddr = new Map(regs.map((r) => [r.contractAddr, r]))

  // 2. Registrations
  const registered = await publicClient.getLogs({ address: addresses, event: ev("TranscriptRegistered"), fromBlock, toBlock })
  for (const log of registered as any[]) {
    const { recordId, fileHash, holderCommitment, metadataCID, registrar } = log.args
    const registryAddr = log.address.toLowerCase()
    const block = await publicClient.getBlock({ blockNumber: log.blockNumber })
    const inserted = await db.insert(transcripts).values({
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
      notifyHolder(recordId.toLowerCase(), fileHash.toLowerCase(), registryAddr, byAddr.get(registryAddr)?.name || "your university")
        .catch((e) => console.error("[INDEXER EMAIL]", e.message))
    }
  }

  // 3. Revocations and supersessions
  const revoked = await publicClient.getLogs({ address: addresses, event: ev("TranscriptRevoked"), fromBlock, toBlock })
  for (const log of revoked as any[]) {
    const id = log.args.recordId.toLowerCase()
    await db.update(transcripts).set({ status: "Revoked" }).where(eq(transcripts.recordId, id))
    await db.insert(transcriptStatusHistory).values({ recordId: id, oldStatus: "Active", newStatus: "Revoked", reason: log.args.reason || "", changedAt: new Date(), txHash: log.transactionHash })
  }
  const superseded = await publicClient.getLogs({ address: addresses, event: ev("TranscriptSuperseded"), fromBlock, toBlock })
  for (const log of superseded as any[]) {
    const oldId = log.args.oldRecordId.toLowerCase()
    await db.update(transcripts).set({ status: "Superseded", supersededBy: log.args.newRecordId.toLowerCase() }).where(eq(transcripts.recordId, oldId))
    await db.insert(transcriptStatusHistory).values({ recordId: oldId, oldStatus: "Active", newStatus: "Superseded", reason: log.args.reason || "", changedAt: new Date(), txHash: log.transactionHash })
  }

  // 4. Batch anchors (recorded for audit; leaves are verified with proofs, not indexed individually)
  const batches = await publicClient.getLogs({ address: addresses, event: ev("BatchAnchored"), fromBlock, toBlock })
  for (const log of batches as any[]) {
    await db.insert(systemAuditLogs).values({ actorType: "chain", actorAddress: log.args.registrar.toLowerCase(), action: "BATCH_ANCHORED", details: `registry ${log.address} root ${log.args.root} leaves ${log.args.leafCount} manifest ${log.args.manifestCID}` })
  }

  // 5. Registrar role mirror
  for (const [name, active] of [["RoleGranted", true], ["RoleRevoked", false]] as const) {
    const logs = await publicClient.getLogs({ address: addresses, event: ev(name), args: { role: REGISTRAR_ROLE }, fromBlock, toBlock })
    for (const log of logs as any[]) {
      await db.insert(registryRegistrars).values({ registryAddr: log.address.toLowerCase(), account: log.args.account.toLowerCase(), active })
        .onConflictDoUpdate({ target: [registryRegistrars.registryAddr, registryRegistrars.account], set: { active, updatedAt: new Date() } })
    }
  }
}

export async function startIndexer() {
  if (!FACTORY_ADDRESS) {
    console.warn("[INDEXER] FACTORY_ADDRESS not set: indexer not started.")
    return
  }
  const state = await db.query.indexerState.findFirst({ where: eq(indexerState.chainId, CHAIN_ID) })
  let next = state ? state.lastBlock + 1n : START_BLOCK
  if (!state) await db.insert(indexerState).values({ chainId: CHAIN_ID, lastBlock: START_BLOCK > 0n ? START_BLOCK - 1n : 0n, updatedAt: new Date() })
  console.log(`[INDEXER] chain ${CHAIN_ID}, factory ${FACTORY_ADDRESS}, from block ${next}`)

  const loop = async () => {
    try {
      const head = await publicClient.getBlockNumber()
      const safe = head > CONFIRMATIONS ? head - CONFIRMATIONS : head
      if (next > safe) return void setTimeout(loop, 6000)
      const to = next + CHUNK - 1n > safe ? safe : next + CHUNK - 1n
      await processRange(next, to)
      await db.update(indexerState).set({ lastBlock: to, updatedAt: new Date() }).where(and(eq(indexerState.chainId, CHAIN_ID)))
      next = to + 1n
      setTimeout(loop, 1000)
    } catch (e) {
      console.error("[INDEXER] error, retrying in 15 s:", (e as Error).message)
      setTimeout(loop, 15000)
    }
  }
  loop()
}

if (process.argv[1] === __filename) startIndexer().catch(console.error)
