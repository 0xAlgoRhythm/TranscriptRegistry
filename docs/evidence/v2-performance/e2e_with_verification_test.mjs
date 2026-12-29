/**
 * End-to-end test of BTCVS v2: contracts on a local Anvil chain + real API + real indexer + PostgreSQL.
 * Pinata is replaced by a local mock (the mock also records what would be published to IPFS).
 *
 * Requirements: anvil and forge on PATH, an EMPTY PostgreSQL database with migrations applied,
 * and the backend compiled (npx tsc --outDir <dir>).
 *
 *   DATABASE_URL=postgresql://... BACKEND_DIST=/tmp/btcvs-dist node test/e2e.mjs
 *
 * Writes a JSON report to ../analysis/e2e_results.json.
 */
import { spawn, execFileSync } from "node:child_process"
import http from "node:http"
import { createHash } from "node:crypto"
import { writeFileSync, readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { createWalletClient, createPublicClient, http as vhttp, parseAbi, keccak256, toBytes } from "viem"
import { mnemonicToAccount } from "viem/accounts"
import { foundry } from "viem/chains"
import pg from "pg"

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, "../..")
const RPC = "http://127.0.0.1:8547"
const API = "http://127.0.0.1:3101"
const API_DEAD_CHAIN = "http://127.0.0.1:3102"
const MNEMONIC = "test test test test test test test test test test test junk"
const acct = (i) => mnemonicToAccount(MNEMONIC, { addressIndex: i })
const [deployer, registrarA, uniAdmin, studentS, registrarD, otherStudent] = [0, 1, 2, 3, 4, 5].map(acct)
const pk = (i) => "0x" + Buffer.from(mnemonicToAccount(MNEMONIC, { addressIndex: i }).getHdKey().privateKey).toString("hex")

const results = []
const check = (name, ok, detail = "") => {
  results.push({ name, ok: !!ok, detail })
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const procs = []
const run = (cmd, args, env = {}, log) => {
  const p = spawn(cmd, args, { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] })
  if (log) { p.stdout.on("data", (d) => log.push(String(d))); p.stderr.on("data", (d) => log.push(String(d))) }
  procs.push(p)
  return p
}

// ── mock Pinata ──
const pinned = []
const mock = http.createServer((req, res) => {
  let b = ""
  req.on("data", (d) => (b += d))
  req.on("end", () => {
    pinned.push(JSON.parse(b))
    res.setHeader("content-type", "application/json")
    res.end(JSON.stringify({ IpfsHash: "bafkreimock" + String(pinned.length).padStart(48, "0"), PinSize: b.length }))
  })
}).listen(4010)

async function api(base, method, p, { wallet, email, body, origin } = {}) {
  const headers = { "content-type": "application/json" }
  if (wallet) headers["x-dev-wallet"] = wallet
  if (email) headers["x-dev-email"] = email
  if (origin) headers["origin"] = origin
  const r = await fetch(base + p, { method, headers, body: body ? JSON.stringify(body) : undefined })
  let json = null
  try { json = await r.json() } catch {}
  return { status: r.status, json, headers: r.headers }
}

try {
  // ── chain ──
  run("anvil", ["--port", "8547", "--silent"])
  await sleep(1500)
  const out = execFileSync("forge", ["script", "script/DeployBeacon.s.sol:DeployBeacon", "--rpc-url", RPC, "--broadcast", "--slow"], {
    cwd: repo, env: { ...process.env, PRIVATE_KEY: pk(0), PILOT_REGISTRAR: registrarA.address, PILOT_UNI_ADMIN: uniAdmin.address },
  }).toString()
  const factory = out.match(/Factory: (0x[0-9a-fA-F]{40})/)[1]
  const registryA = out.match(/Registry 0 (0x[0-9a-fA-F]{40})/)[1]
  const pub = createPublicClient({ chain: foundry, transport: vhttp(RPC) })
  const wallet = (a) => createWalletClient({ account: a, chain: foundry, transport: vhttp(RPC) })
  const factoryAbi = parseAbi(["function deployUniversityProxy(string,address,address) returns (uint256,address)"])
  const regAbi = parseAbi([
    "function registerTranscript(bytes32,bytes32,string) returns (bytes32)",
    "function revokeTranscript(bytes32,string)",
  ])
  const h = await wallet(deployer).writeContract({ address: factory, abi: factoryAbi, functionName: "deployUniversityProxy", args: ["Institution D (pilot)", uniAdmin.address, registrarD.address] })
  await pub.waitForTransactionReceipt({ hash: h })
  check("contracts deployed to local chain", !!factory && !!registryA, `factory ${factory}`)

  // ── backend (two instances: one with a live chain, one whose RPC is unreachable) ──
  const common = {
    DATABASE_URL: process.env.DATABASE_URL, CHAIN_ID: "31337", FACTORY_ADDRESS: factory, START_BLOCK: "0", INDEXER_CONFIRMATIONS: "0",
    AUTH_DEV_MODE: "true", NODE_ENV: "test", METADATA_MASTER_KEY: "11".repeat(32), OTP_PEPPER: "p".repeat(40),
    PINATA_JWT: "test", PINATA_API_URL: "http://127.0.0.1:4010", CORS_ORIGINS: "http://localhost:3000", PLATFORM_ADMINS: deployer.address,
    SMTP_HOST: "", GMAIL_USER: "", GMAIL_APP_PASSWORD: "", SMTP_USER: "", SMTP_PASS: "",
  }
  const dist = process.env.BACKEND_DIST
  const logA = [], logB = []
  run("node", [path.join(dist, "index.js")], { ...common, PORT: "3101", RPC_URL: RPC }, logA)
  run("node", [path.join(dist, "index.js")], { ...common, PORT: "3102", RPC_URL: "http://127.0.0.1:9" , FACTORY_ADDRESS: "" }, logB)
  for (let i = 0; i < 40; i++) { try { await fetch(API + "/api"); break } catch { await sleep(500) } }

  // wait for the indexer to pick up the four registries
  let unis = []
  for (let i = 0; i < 40 && unis.length < 4; i++) { unis = (await api(API, "GET", "/api/universities")).json || []; await sleep(500) }
  check("indexer mirrored 4 registries from UniversityDeployed events", unis.length === 4)
  check("public university list exposes no registrar email", unis.every((u) => !("registrarEmail" in u)))
  const uniA = unis.find((u) => u.contractAddr === registryA.toLowerCase())
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL })
  await db.connect()
  await db.query("update universities set registrar_email = 'registry@institution-a.test' where university_id = $1", [uniA.universityId])

  // ── CORS ──
  const evil = await api(API, "GET", "/api", { origin: "https://evil.example" })
  const good = await api(API, "GET", "/api", { origin: "http://localhost:3000" })
  check("CORS refuses an unknown origin", !evil.headers.get("access-control-allow-origin"))
  check("CORS allows the configured frontend", good.headers.get("access-control-allow-origin") === "http://localhost:3000")

  // ── onboarding ──
  const sEmail = "student.s@uni-a.test"
  let r = await api(API, "POST", "/api/students", { body: { fullName: "Test Student", studentId: "UEW-0001", universityId: uniA.universityId } })
  check("signup without authentication is refused", r.status === 401, `status ${r.status}`)
  r = await api(API, "POST", "/api/students", { wallet: studentS.address, email: sEmail, body: { fullName: "Test Student", studentId: "UEW-0001", universityId: uniA.universityId, walletAddress: otherStudent.address } })
  check("student signs up; wallet taken from identity, not body", r.status < 300 && (await db.query("select wallet_address from students where student_id='UEW-0001'")).rows[0]?.wallet_address === studentS.address.toLowerCase(), `status ${r.status}`)

  r = await api(API, "PUT", `/api/students/${studentS.address}/status`, { body: { status: "approved" } })
  check("approval without authentication is refused", r.status === 401, `status ${r.status}`)
  r = await api(API, "PUT", `/api/students/${studentS.address}/status`, { wallet: otherStudent.address, body: { status: "approved" } })
  check("a non-registrar cannot approve students", r.status === 403, `status ${r.status}`)
  r = await api(API, "PUT", `/api/students/${studentS.address}/status`, { wallet: registrarD.address, body: { status: "approved", registrarAddress: registrarA.address } })
  check("a registrar of another institution cannot approve this student", r.status === 403, `status ${r.status}`)
  r = await api(API, "PUT", `/api/students/${studentS.address}/status`, { wallet: registrarA.address, body: { status: "approved" } })
  check("the student's own registrar approves", r.status === 200, `status ${r.status}`)

  r = await api(API, "GET", `/api/registrar/students/${registrarA.address}`, { wallet: registrarD.address })
  check("a registrar cannot list another registrar's students", r.status === 403, `status ${r.status}`)
  r = await api(API, "GET", `/api/students/search?q=test`, { wallet: registrarD.address })
  check("student search is scoped to the registrar's institution", r.status === 200 && Array.isArray(r.json) && r.json.length === 0)

  // ── issuance ──
  const pdf = Buffer.from("%PDF-1.4 sample transcript for UEW-0001 " + Date.now())
  const fileHash = "0x" + createHash("sha256").update(pdf).digest("hex")
  const reference = "0x" + createHash("sha256").update("ref" + Date.now()).digest("hex").slice(0, 32)
  r = await api(API, "POST", "/api/ipfs/upload", { wallet: registrarA.address, body: { studentAddress: studentS.address, registryAddress: registryA, major: "BSc ICT Education", gpa: "3.60" } })
  check("upload without a valid file hash is refused (no random fallback)", r.status === 400, `status ${r.status}`)
  r = await api(API, "POST", "/api/ipfs/upload", { wallet: registrarD.address, body: { fileHash, studentAddress: studentS.address, registryAddress: registryA } })
  check("a registrar cannot upload for another institution's registry", r.status === 403, `status ${r.status}`)
  r = await api(API, "POST", "/api/ipfs/upload", { wallet: registrarA.address, body: { fileHash, studentAddress: studentS.address, registryAddress: registryA, major: "BSc ICT Education", level: "400", gradYear: "2026", gpa: "3.60", tempRecordId: reference, courses: [{ code: "ICT401", grade: "A" }] } })
  check("registrar uploads metadata", r.status === 200 && r.json?.holderCommitment, `status ${r.status}`)
  const { cid, holderCommitment, recordId } = r.json
  const p0 = pinned.at(-1)
  const pinnedText = JSON.stringify(p0)
  check("pinned content is ciphertext only (no name, ID, GPA)", p0.pinataContent.alg === "AES-256-GCM" && !/Test Student|UEW-0001|3\.60|ICT Education/.test(pinnedText))
  check("pin metadata carries no personal data", !/Test Student|UEW-0001|student/i.test(JSON.stringify(p0.pinataMetadata)))
  check("holder commitment differs from the plain wallet hash (unlinkable)", holderCommitment !== keccak256(registrarA.address))

  const tx = await wallet(registrarA).writeContract({ address: registryA, abi: regAbi, functionName: "registerTranscript", args: [holderCommitment, fileHash, cid] })
  const rc = await pub.waitForTransactionReceipt({ hash: tx })
  check("registrar registers on-chain with the returned commitment", rc.status === "success", `gas ${rc.gasUsed}`)

  let v
  for (let i = 0; i < 40; i++) { v = await api(API, "GET", `/api/public/verify?recordId=${recordId}`); if (v.status === 200) break; await sleep(500) }
  check("public verification by record id: VERIFIED from the chain", v.json?.verified === true && v.json?.verdict === "VERIFIED", v.json?.verdict)
  check("verification response contains no email or wallet", !/@|0x[0-9a-f]{40}"/i.test(JSON.stringify(v.json?.student || {})))
  v = await api(API, "GET", `/api/public/verify?recordId=${reference}`)
  check("QR reference resolves to the on-chain record", v.json?.verified === true, v.json?.verdict)


  // ===== added experiment: latency and altered-document detection (fictional documents) =====
  {
    const abi2 = [
      { type:"function", name:"registerTranscripts", stateMutability:"nonpayable", inputs:[{type:"bytes32[]"},{type:"bytes32[]"},{type:"string[]"}], outputs:[{type:"bytes32[]"}] },
      { type:"function", name:"revokeTranscript", stateMutability:"nonpayable", inputs:[{type:"bytes32"},{type:"string"}], outputs:[] },
      { type:"function", name:"verifyDocument", stateMutability:"view", inputs:[{type:"bytes32"}], outputs:[{type:"bytes32"},{type:"tuple",components:[{name:"holderCommitment",type:"bytes32"},{name:"cidHash",type:"bytes32"},{name:"issuedAt",type:"uint64"},{name:"revokedAt",type:"uint64"},{name:"status",type:"uint8"},{name:"supersededBy",type:"bytes32"}]}] } ]
    const D = process.env.DOCS, dirs = readdirSync(D).sort()
    const sha = (b) => "0x" + createHash("sha256").update(b).digest("hex")
    const fh = dirs.map((d) => sha(readFileSync(`${D}/${d}/original.pdf`)))
    const t0 = await wallet(registrarA).writeContract({ address: registryA, abi: abi2, functionName: "registerTranscripts", args: [fh.map((x) => keccak256(x)), fh, fh.map((_, i) => "bafkreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy")] })
    await pub.waitForTransactionReceipt({ hash: t0 })
    const other = unis.find((u) => u.contractAddr !== registryA.toLowerCase()).contractAddr
    const ST = ["None", "Active", "Revoked", "Superseded"], tally = {}, latA = []
    const q = async (reg, file) => { const a = performance.now(); const b = readFileSync(file); const hash = "0x" + Buffer.from(await crypto.subtle.digest("SHA-256", b)).toString("hex"); const [, rec] = await pub.readContract({ address: reg, abi: abi2, functionName: "verifyDocument", args: [hash] }); latA.push(performance.now() - a); return ST[rec.status] }
    const add = (k, v) => { (tally[k] ??= {})[v] = (tally[k][v] || 0) + 1 }
    for (const d of dirs) for (const f of readdirSync(`${D}/${d}`)) add(f.replace(".pdf", ""), await q(registryA, `${D}/${d}/${f}`))
    for (const d of dirs) add("original_checked_at_wrong_institution", await q(other, `${D}/${d}/original.pdf`))
    for (const i of [...Array(20).keys()]) { const id = (await pub.readContract({ address: registryA, abi: abi2, functionName: "verifyDocument", args: [fh[i]] }))[0]; const x = await wallet(registrarA).writeContract({ address: registryA, abi: abi2, functionName: "revokeTranscript", args: [id, "test"] }); await pub.waitForTransactionReceipt({ hash: x }); add("original_after_revocation", await q(registryA, `${D}/${dirs[i]}/original.pdf`)) }
    const latB = []; let okB = 0
    for (let i = 0; i < 520; i++) { const a = performance.now(); const x = await fetch(`${API}/api/public/verify?recordId=${recordId}`, { headers: { "x-forwarded-for": `10.0.${i >> 8}.${i & 255}` } }); const j = await x.json(); const t = performance.now() - a; if (i >= 20) { latB.push(t); if (j.verdict === "VERIFIED") okB++ } }
    writeFileSync(process.env.EXP_OUT, JSON.stringify({ ranAt: new Date().toISOString(), documents: dirs.length, tally, pathA_ms: latA.slice(20), pathB_ms: latB, pathB_verified: okB }, null, 1))
  }
  await db.query("update transcripts set metadata_cid = 'bafkreiTAMPERED' where record_id = $1", [recordId])
  v = await api(API, "GET", `/api/public/verify?recordId=${recordId}`)
  check("tampered database row is detected (not reported verified)", v.json?.verified === false && v.json?.verdict === "INTEGRITY_MISMATCH", v.json?.verdict)
  await db.query("update transcripts set metadata_cid = $1 where record_id = $2", [cid, recordId])

  v = await api(API_DEAD_CHAIN, "GET", `/api/public/verify?recordId=${recordId}`)
  check("unreachable chain gives CHAIN_UNAVAILABLE, never VERIFIED", v.json?.verified === false && v.json?.verdict === "CHAIN_UNAVAILABLE", v.json?.verdict)

  // ── privacy of metadata and sharing ──
  r = await api(API, "GET", `/api/ipfs/metadata/${cid}`, { wallet: otherStudent.address })
  check("another user cannot read the transcript metadata", r.status === 403, `status ${r.status}`)
  r = await api(API, "GET", `/api/ipfs/metadata/${cid}`, { wallet: studentS.address })
  check("the holder can read their metadata; salt is never returned", r.status === 200 && !("holderSalt" in r.json))
  v = await api(API, "GET", `/api/public/verify?studentId=UEW-0001`)
  check("lookup by student ID without consent hides details", v.json?.requestAccessRequired === true && !v.json?.student)
  r = await api(API, "POST", "/api/access/share", { wallet: otherStudent.address, body: { recordId, days: 7 } })
  check("only the holder can create a share link", r.status === 403, `status ${r.status}`)
  r = await api(API, "POST", "/api/access/share", { wallet: studentS.address, body: { recordId, recipientName: "HR Officer", recipientOrg: "Employer Ltd", days: 7 } })
  const token = r.json?.token
  v = await api(API, "GET", `/api/public/verify?studentId=UEW-0001&token=${token}`)
  check("holder's share link grants the verifier full details", v.json?.authorizedBy && v.json?.student?.fullName === "Test Student")
  check("authorised verifier receives the transcript content", v.json?.metadata?.programme?.major === "BSc ICT Education")
  await api(API, "DELETE", `/api/access/share/${r.json?.id}`, { wallet: studentS.address })
  v = await api(API, "GET", `/api/public/verify?studentId=UEW-0001&token=${token}`)
  check("revoked share link stops working", v.status === 403, `status ${v.status}`)

  // ── wallet hijack prevention ──
  const sid = (await db.query("select id from students where student_id='UEW-0001'")).rows[0].id
  await db.query("update students set wallet_address = null where id = $1", [sid])
  r = await api(API, "PUT", `/api/students/${sid}/self-bind-wallet`, { wallet: otherStudent.address, email: "attacker@evil.test", body: { walletAddress: otherStudent.address, email: sEmail } })
  check("self-bind refuses a caller whose verified email does not match", r.status === 404, `status ${r.status}`)
  r = await api(API, "PUT", `/api/students/${sid}/self-bind-wallet`, { wallet: studentS.address, email: sEmail })
  check("self-bind succeeds for the verified owner", r.status === 200, `status ${r.status}`)

  // ── OTP ──
  r = await api(API, "POST", "/api/registrar/otp/request", { wallet: otherStudent.address })
  check("non-registrars cannot request registrar OTPs", r.status === 403, `status ${r.status}`)
  await db.query("insert into registrar_otps (email, otp_hash, registrar_address, expires_at) values ($1, $2, $3, now() + interval '10 minutes')", ["registry@institution-a.test", createHash("sha256").update("x").digest("hex"), registrarA.address.toLowerCase()])
  let codes = []
  for (let i = 0; i < 6; i++) codes.push((await api(API, "POST", "/api/registrar/otp/verify-and-approve", { wallet: registrarA.address, body: { otp: String(100000 + i), targetWalletAddresses: [studentS.address] } })).status)
  check("OTP guessing is cut off (attempt limit / rate limit)", codes.slice(0, 5).every((s) => s === 400) && (codes[5] === 429), codes.join(","))
  const row = (await db.query("select otp_hash from registrar_otps order by id desc limit 1")).rows[0]
  check("stored OTP value is a 64-hex keyed hash, not the code", /^[0-9a-f]{64}$/.test(row.otp_hash))

  // ── revocation ──
  const tx2 = await wallet(registrarA).writeContract({ address: registryA, abi: regAbi, functionName: "revokeTranscript", args: [recordId, "issued in error"] })
  await pub.waitForTransactionReceipt({ hash: tx2 })
  v = await api(API, "GET", `/api/public/verify?recordId=${recordId}`)
  check("revoked on-chain is reported REVOKED immediately (chain read, not index)", v.json?.verified === false && v.json?.verdict === "REVOKED", v.json?.verdict)

  // ── admin ──
  r = await api(API, "GET", "/api/audit-logs", { wallet: registrarA.address })
  check("audit log is admin-only", r.status === 403, `status ${r.status}`)
  r = await api(API, "GET", "/api/audit-logs", { wallet: deployer.address })
  check("platform admin can read the audit log", r.status === 200, `status ${r.status}`)
  await db.end()
} catch (e) {
  check("test harness error", false, e.stack || String(e))
} finally {
  const passed = results.filter((x) => x.ok).length
  console.log(`\n${passed}/${results.length} checks passed`)
  writeFileSync(path.resolve(repo, "analysis/e2e_results.json"), JSON.stringify({ ranAt: new Date().toISOString(), passed, total: results.length, results }, null, 2))
  for (const p of procs) p.kill("SIGTERM")
  mock.close()
  process.exit(passed === results.length ? 0 : 1)
}
