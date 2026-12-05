/**
 * Encryption of credential metadata before it is pinned to public IPFS, and keyed hashing for OTPs.
 *
 * - Metadata is encrypted with AES-256-GCM. The per-record key is derived with HKDF-SHA256 from
 *   METADATA_MASTER_KEY (32 bytes, hex) and the record's random reference, so one leaked record key
 *   does not expose other records. Only ciphertext, IV and tag are pinned; the pin metadata carries no
 *   personal data. Decryption happens server-side for authorised viewers only.
 * - OTPs are stored as HMAC-SHA256(OTP_PEPPER, otp). A plain hash of a 6-digit code can be reversed by
 *   trying all 10^6 values; a keyed hash cannot without the pepper.
 */
import "./env.js"
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, randomInt, timingSafeEqual } from "crypto"

function masterKey(): Buffer {
  const hex = process.env.METADATA_MASTER_KEY || ""
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) {
    throw new Error("METADATA_MASTER_KEY must be set to 64 hex characters (32 bytes). Generate with: openssl rand -hex 32")
  }
  return Buffer.from(hex, "hex")
}

function recordKey(reference: string): Buffer {
  return Buffer.from(hkdfSync("sha256", masterKey(), Buffer.from(reference, "utf8"), Buffer.from("btcvs/metadata/v1"), 32))
}

export interface EncryptedEnvelope {
  v: 1
  alg: "AES-256-GCM"
  kdf: "HKDF-SHA256"
  ref: string
  iv: string
  tag: string
  ct: string
}

export function encryptMetadata(reference: string, payload: unknown): EncryptedEnvelope {
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", recordKey(reference), iv)
  cipher.setAAD(Buffer.from(reference, "utf8"))
  const ct = Buffer.concat([cipher.update(JSON.stringify(payload), "utf8"), cipher.final()])
  return { v: 1, alg: "AES-256-GCM", kdf: "HKDF-SHA256", ref: reference, iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), ct: ct.toString("base64") }
}

export function decryptMetadata(env: EncryptedEnvelope): unknown {
  const decipher = createDecipheriv("aes-256-gcm", recordKey(env.ref), Buffer.from(env.iv, "base64"))
  decipher.setAAD(Buffer.from(env.ref, "utf8"))
  decipher.setAuthTag(Buffer.from(env.tag, "base64"))
  const pt = Buffer.concat([decipher.update(Buffer.from(env.ct, "base64")), decipher.final()])
  return JSON.parse(pt.toString("utf8"))
}

export const randomHex32 = (): `0x${string}` => `0x${randomBytes(32).toString("hex")}`
export const randomToken = (bytes = 24): string => randomBytes(bytes).toString("base64url")
export const generateOtp = (): string => randomInt(0, 1_000_000).toString().padStart(6, "0")

function pepper(): Buffer {
  const p = process.env.OTP_PEPPER || ""
  if (p.length < 32) throw new Error("OTP_PEPPER must be set (at least 32 characters). Generate with: openssl rand -hex 32")
  return Buffer.from(p, "utf8")
}

export const hashOtp = (otp: string): string => createHmac("sha256", pepper()).update(otp).digest("hex")

export function otpMatches(otp: string, storedHash: string): boolean {
  const a = Buffer.from(hashOtp(otp), "hex")
  const b = Buffer.from(storedHash, "hex")
  return a.length === b.length && timingSafeEqual(a, b)
}
