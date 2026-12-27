import { createPublicClient, http, parseAbiItem, isAddress, keccak256, encodePacked } from "viem"
import { sepolia } from "viem/chains"
import { db } from "../db/connection.js"
import { universities, transcripts, transcriptStatusHistory, indexerState, verifications, registrarEmails, students } from "../db/schema.js"
import { eq, sql } from "drizzle-orm"
import dotenv from "dotenv"
import path from "path"
import { fileURLToPath } from "url"
import nodemailer from "nodemailer"
import { generateEmailTemplate } from "../utils/email.js"

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

dotenv.config({ path: path.resolve(__dirname, "../../.env") })

// Set up Nodemailer transport
let transporter: nodemailer.Transporter | null = null;
const smtpHost = process.env.SMTP_HOST;
const smtpPort = process.env.SMTP_PORT ? parseInt(process.env.SMTP_PORT) : 587;
const smtpUser = process.env.SMTP_USER || process.env.GMAIL_USER;
const smtpPass = (process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD || "").replace(/\s/g, "");

if (smtpHost && smtpUser && smtpPass) {
  transporter = nodemailer.createTransport({
    host: smtpHost,
    port: smtpPort,
    secure: smtpPort === 465,
    auth: {
      user: smtpUser,
      pass: smtpPass,
    },
  });
  console.log(`[INDEXER EMAIL] Nodemailer initialized with ${smtpUser} via ${smtpHost}`);
} else if (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) {
  const gmailPass = process.env.GMAIL_APP_PASSWORD.replace(/\s/g, "");
  transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: process.env.GMAIL_USER,
      pass: gmailPass,
    },
  });
  console.log(`[INDEXER EMAIL] Nodemailer initialized with ${process.env.GMAIL_USER}`);
} else {
  console.log(`[INDEXER EMAIL] Nodemailer not initialized. Missing configuration in .env`);
}

const RPC_URL = process.env.BASE_SEPOLIA_RPC_URL || "https://sepolia.drpc.org"
const FACTORY_ADDRESS = (process.env.FACTORY_ADDRESS || "0x3828Ddf3dC3bdB4f9F838e498e4B5536bb74230e") as `0x${string}`
// Safe Sepolia start block for the deployed contract; override with START_BLOCK (the factory's deployment block)
// so a fresh database does not have to scan millions of empty blocks.
const START_BLOCK = BigInt(process.env.START_BLOCK || "6200000")
// Blocks per getLogs request. Public RPCs cap the range (e.g. Tenderly: 1400 without a key), so set
// INDEXER_CHUNK to fit the RPC in use.
const CHUNK = BigInt(process.env.INDEXER_CHUNK || "5000")
const CONFIRMATIONS = 3n

/** A database handle inside `db.transaction`: one range is indexed atomically together with its checkpoint. */
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

const publicClient = createPublicClient({
  chain: sepolia,
  transport: http(RPC_URL),
})

/** A holder email to send once the range that produced it has been committed. */
interface PendingNotice { recordId: string; studentHash: string; registryAddr: string; uniName: string }

/** Emails the student whose wallet hashes to `studentHash` that their transcript was registered. */
async function notifyHolder({ recordId, studentHash, registryAddr, uniName }: PendingNotice) {
  if (!transporter) return
  const allStudents = await db.select().from(students)
  let studentMatch = null
  for (const s of allStudents) {
    if (s.walletAddress && isAddress(s.walletAddress)) {
      const h = keccak256(encodePacked(["address"], [s.walletAddress as `0x${string}`]))
      if (h === studentHash) {
        studentMatch = s
        break
      }
    }
  }
  if (!studentMatch) return

  const frontendBase = process.env.FRONTEND_URL || "http://localhost:3000"
  const verifyUrl = `${frontendBase}/verify/${recordId}?registry=${registryAddr}`

  const messageHtml = `
    <h2 style="color: #6c5bf0; padding-bottom: 10px;">TRANSCRIPT SECURED ON-CHAIN</h2>
    <p>Hello <strong>${studentMatch.fullName}</strong>,</p>
    <p>Your official academic transcript has been successfully registered on-chain by <strong>${uniName}</strong>.</p>
    <div class="details-box">
      <p><span class="label">Student Name:</span> <strong>${studentMatch.fullName}</strong></p>
      <p><span class="label">Student ID:</span> <strong>${studentMatch.studentId}</strong></p>
      <p><span class="label">Record Hash:</span> <strong>${recordId}</strong></p>
      <p><span class="label">Registry:</span> <strong>${registryAddr}</strong></p>
    </div>
    <p>You can verify this credential instantly through the platform.</p>
    <div class="button-container">
      <a href="${verifyUrl}" class="button">View Transcript</a>
    </div>
  `;

  await transporter.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER || process.env.GMAIL_USER,
    to: studentMatch.email,
    subject: `📜 CredAxis — Your Transcript Has Been Issued On-Chain!`,
    html: generateEmailTemplate("Transcript Issued On-Chain", messageHtml)
  })
  console.log(`[INDEXER EMAIL] Notification sent to student: ${studentMatch.email}`)
}

/** Indexes the events of one block range inside the caller's transaction. */
async function processRange(tx: Tx, fromBlock: bigint, toBlock: bigint): Promise<PendingNotice[]> {
  const notices: PendingNotice[] = []
  // 1. Fetch UniversityDeployed events from Factory
  const factoryLogs = await publicClient.getLogs({
    address: FACTORY_ADDRESS,
    event: parseAbiItem("event UniversityDeployed(uint256 indexed universityId, address indexed contractAddress, string universityName, address indexed registrar, uint256 timestamp)"),
    fromBlock,
    toBlock,
  })

  for (const log of factoryLogs) {
    const { universityId, contractAddress, universityName, registrar, timestamp } = log.args
    if (universityId !== undefined && contractAddress && registrar && universityName) {
      console.log(`[EVENT] Deployed university: ${universityName} at registry ${contractAddress}`)
      
      // Lookup email associated with this deployment tx hash
      const emailMap = await tx.query.registrarEmails.findFirst({
        where: eq(registrarEmails.txHash, log.transactionHash.toLowerCase())
      })
      const registrarEmail = emailMap ? emailMap.email : null

      await tx.insert(universities).values({
        universityId: Number(universityId),
        name: universityName,
        contractAddr: contractAddress.toLowerCase(),
        registrar: registrar.toLowerCase(),
        registrarEmail: registrarEmail,
        deployedAt: new Date(Number(timestamp) * 1000),
        isActive: true,
        txHash: log.transactionHash,
        blockNumber: log.blockNumber,
      }).onConflictDoUpdate({
        target: universities.universityId,
        set: {
          contractAddr: contractAddress.toLowerCase(),
          registrar: registrar.toLowerCase(),
          // Qualified with the table: a bare registrar_email is ambiguous with EXCLUDED in ON CONFLICT.
          registrarEmail: registrarEmail || sql`${universities.registrarEmail}`,
          isActive: true,
        }
      })
    }
  }

  // Get list of all deployed registry addresses to fetch transcript event logs
  const allRegistries = await tx.select({ contractAddr: universities.contractAddr }).from(universities)
  const registryAddresses = allRegistries.map((r: { contractAddr: string }) => r.contractAddr as `0x${string}`)

  if (registryAddresses.length > 0) {
    // 2. Fetch TranscriptRegistered events from registries
    const registeredLogs = await publicClient.getLogs({
      address: registryAddresses,
      event: parseAbiItem("event TranscriptRegistered(bytes32 indexed recordId, bytes32 indexed studentHash, string metadataCID, bytes32 fileHash, address indexed issuer, uint256 timestamp)"),
      fromBlock,
      toBlock,
    })

    for (const log of registeredLogs) {
      const { recordId, studentHash, metadataCID, fileHash, issuer, timestamp } = log.args
      if (recordId && studentHash && metadataCID && fileHash && issuer && timestamp) {
        const registryAddr = log.address.toLowerCase()
        const uni = await tx.query.universities.findFirst({
          where: eq(universities.contractAddr, registryAddr)
        })

        console.log(`[EVENT] Registered transcript for student hash: ${studentHash} at registry: ${registryAddr}`)
        await tx.insert(transcripts).values({
          recordId: recordId,
          studentHash: studentHash,
          metadataCid: metadataCID,
          fileHash: fileHash,
          issuer: issuer.toLowerCase(),
          registryAddr: registryAddr,
          universityId: uni ? uni.universityId : null,
          issuedAt: new Date(Number(timestamp) * 1000),
          status: "Active",
          txHash: log.transactionHash,
          blockNumber: log.blockNumber,
        }).onConflictDoNothing()

            // The holder email is sent after this range commits (see syncOnce).
        notices.push({ recordId, studentHash, registryAddr, uniName: uni ? uni.name : "your university" })
      }
    }

    // 3. Fetch TranscriptStatusUpdated events (suspensions/revocations)
    const statusLogs = await publicClient.getLogs({
      address: registryAddresses,
      event: parseAbiItem("event TranscriptStatusUpdated(bytes32 indexed recordId, uint8 oldStatus, uint8 newStatus, string reason)"),
      fromBlock,
      toBlock,
    })

    const statusMap: Record<number, string> = {
      0: "Active",
      1: "Revoked",
      2: "Amended",
    }

    for (const log of statusLogs) {
      const { recordId, oldStatus, newStatus, reason } = log.args
      if (recordId && oldStatus !== undefined && newStatus !== undefined) {
        const oldStatusStr = statusMap[oldStatus] || "Unknown"
        const newStatusStr = statusMap[newStatus] || "Unknown"

        console.log(`[EVENT] Updated status of transcript ${recordId}: ${oldStatusStr} -> ${newStatusStr}`)

        // Update transcript entry
        await tx.update(transcripts)
          .set({ status: newStatusStr })
          .where(eq(transcripts.recordId, recordId))

        // Add to status updates history table
        await tx.insert(transcriptStatusHistory).values({
          recordId: recordId,
          oldStatus: oldStatusStr,
          newStatus: newStatusStr,
          reason: reason || "",
          changedAt: new Date(),
          txHash: log.transactionHash,
        })
      }
    }

    // 4. Fetch TranscriptVerified events
    const verifiedLogs = await publicClient.getLogs({
      address: registryAddresses,
      event: parseAbiItem("event TranscriptVerified(bytes32 indexed recordId, address indexed verifier, uint256 timestamp)"),
      fromBlock,
      toBlock,
    })

    for (const log of verifiedLogs) {
      const { recordId, verifier, timestamp } = log.args
      if (recordId && verifier && timestamp) {
        console.log(`[EVENT] Verified transcript: ${recordId} by verifier ${verifier}`)
        await tx.insert(verifications).values({
          recordId: recordId,
          verifier: verifier.toLowerCase(),
          verifiedAt: new Date(Number(timestamp) * 1000),
          txHash: log.transactionHash,
          blockNumber: log.blockNumber,
        }).onConflictDoNothing()
      }
    }

    // 5. Fetch RegistrarUpdated events
    const registrarLogs = await publicClient.getLogs({
      address: registryAddresses,
      event: parseAbiItem("event RegistrarUpdated(address indexed oldRegistrar, address indexed newRegistrar)"),
      fromBlock,
      toBlock,
    })

    for (const log of registrarLogs) {
      const { oldRegistrar, newRegistrar } = log.args
      if (oldRegistrar && newRegistrar) {
        const registryAddr = log.address.toLowerCase()
        console.log(`[EVENT] Updated registrar for registry ${registryAddr}: ${oldRegistrar} -> ${newRegistrar}`)
        await tx.update(universities)
          .set({ registrar: newRegistrar.toLowerCase() })
          .where(eq(universities.contractAddr, registryAddr))
      }
    }
  }

  return notices
}

export type SyncResult =
  | { status: "busy" } // another invocation holds the checkpoint row
  | { status: "synced"; fromBlock: string; toBlock: string; head: string; chunks: number; caughtUp: boolean }

/** Creates the checkpoint row on first run; a no-op afterwards. */
async function ensureCheckpoint() {
  await db.insert(indexerState).values({ chainId: sepolia.id, lastBlock: START_BLOCK - 1n, updatedAt: new Date() }).onConflictDoNothing()
}

/**
 * Indexes at most one chunk of confirmed blocks. The checkpoint row is locked with FOR UPDATE SKIP LOCKED inside
 * the transaction, so concurrent callers (cron pinger, frontend pokes, local loop) never index the same range twice,
 * and the events of a range are committed together with the checkpoint or not at all.
 */
async function syncChunk(safeHead: bigint): Promise<{ from: bigint; to: bigint; notices: PendingNotice[] } | "busy" | "idle"> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(indexerState).where(eq(indexerState.chainId, sepolia.id)).for("update", { skipLocked: true })
    if (!row) return "busy"
    const from = row.lastBlock + 1n
    if (from > safeHead) return "idle"
    const to = from + CHUNK - 1n > safeHead ? safeHead : from + CHUNK - 1n
    console.log(`Indexing logs from block ${from} to ${to}...`)
    const notices = await processRange(tx, from, to)
    await tx.update(indexerState).set({ lastBlock: to, updatedAt: new Date() }).where(eq(indexerState.chainId, sepolia.id))
    return { from, to, notices }
  })
}

/**
 * Runs up to `maxChunks` chunks, stopping early once caught up or after `budgetMs`. Holder emails are sent (and
 * awaited) only after their range is committed, so a serverless function does not freeze before they go out.
 */
export async function syncOnce(maxChunks = 1, budgetMs = 20_000): Promise<SyncResult> {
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
    const sent = await Promise.allSettled(r.notices.map(notifyHolder))
    for (const s of sent) if (s.status === "rejected") console.error("[INDEXER EMAIL] Failed to send issuance email alert:", s.reason)
    if (caughtUp) break
  }
  return { status: "synced", fromBlock: String(first ?? safeHead), toBlock: String(last ?? safeHead), head: String(head), chunks, caughtUp }
}

/** Long-running polling loop for a persistent server (local development, a VM). Not used on Vercel. */
export async function startIndexer() {
  console.log(`Starting indexer target contract Factory: ${FACTORY_ADDRESS} on Sepolia RPC: ${RPC_URL}`)

  const indexLoop = async () => {
    try {
      const r = await syncOnce(1)
      // Next chunk right away while catching up; otherwise wait about one block
      setTimeout(indexLoop, r.status === "synced" && !r.caughtUp ? 3000 : 12000)
    } catch (error) {
      console.error("Indexer encountered an error sync loop:", error)
      setTimeout(indexLoop, 15000)
    }
  }

  indexLoop()
}

// Enable running direct from cmd
if (process.argv[1] === __filename) {
  startIndexer().catch(console.error)
}
