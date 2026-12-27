// Unit tests for the production configuration guard.
// Run: node --experimental-strip-types --test test/config.test.mjs
import { test } from "node:test"
import assert from "node:assert/strict"
import { productionConfigErrors, assertProductionConfig } from "../lib/config.ts"

const safe = Object.freeze({
  NODE_ENV: "production",
  METADATA_MASTER_KEY: "ab".repeat(32),
  OTP_PEPPER: "p".repeat(32),
  PRIVY_APP_ID: "app-id",
  DATABASE_URL: "postgresql://db/btcvs",
  FACTORY_ADDRESS: "0x" + "1".repeat(40),
  CORS_ORIGINS: "https://app.example,https://www.app.example",
})

test("a complete production configuration is accepted", () => {
  assert.deepEqual(productionConfigErrors(safe), [])
  assert.doesNotThrow(() => assertProductionConfig(safe))
})

test("each unsafe setting is reported", () => {
  const cases = [
    [{ AUTH_DEV_MODE: "true" }, /AUTH_DEV_MODE/],
    [{ METADATA_MASTER_KEY: "abc" }, /METADATA_MASTER_KEY/],
    [{ METADATA_MASTER_KEY: "zz".repeat(32) }, /METADATA_MASTER_KEY/],
    [{ OTP_PEPPER: "short" }, /OTP_PEPPER/],
    [{ PRIVY_APP_ID: "  " }, /PRIVY_APP_ID/],
    [{ DATABASE_URL: undefined }, /DATABASE_URL/],
    [{ FACTORY_ADDRESS: "0x123" }, /FACTORY_ADDRESS/],
    [{ CORS_ORIGINS: "", FRONTEND_URL: "" }, /CORS_ORIGINS/],
    [{ CORS_ORIGINS: "https://ok.example,http://localhost:3000" }, /http:\/\/localhost:3000 must use https/],
  ]
  for (const [override, pattern] of cases) {
    const errors = productionConfigErrors({ ...safe, ...override })
    assert.equal(errors.length, 1, `${JSON.stringify(override)} -> ${errors.join("; ")}`)
    assert.match(errors[0], pattern)
  }
})

test("FRONTEND_URL is used when CORS_ORIGINS is unset", () => {
  assert.deepEqual(productionConfigErrors({ ...safe, CORS_ORIGINS: undefined, FRONTEND_URL: "https://app.example" }), [])
})

test("all problems are listed together and startup is refused", () => {
  assert.throws(() => assertProductionConfig({ NODE_ENV: "production" }), (err) => {
    assert.match(err.message, /METADATA_MASTER_KEY[\s\S]*OTP_PEPPER[\s\S]*PRIVY_APP_ID[\s\S]*DATABASE_URL/)
    return true
  })
})

test("INDEXER_SYNC_SECRET is required only on Vercel", () => {
  assert.deepEqual(productionConfigErrors({ ...safe, INDEXER_SYNC_SECRET: undefined }), [])
  const missing = productionConfigErrors({ ...safe, VERCEL: "1" })
  assert.equal(missing.length, 1)
  assert.match(missing[0], /INDEXER_SYNC_SECRET/)
  assert.match(productionConfigErrors({ ...safe, VERCEL: "1", INDEXER_SYNC_SECRET: "short" })[0], /INDEXER_SYNC_SECRET/)
  assert.deepEqual(productionConfigErrors({ ...safe, VERCEL: "1", INDEXER_SYNC_SECRET: "s".repeat(32) }), [])
})

test("non-production environments are not checked", () => {
  assert.doesNotThrow(() => assertProductionConfig({ NODE_ENV: "test" }))
  assert.doesNotThrow(() => assertProductionConfig({}))
})
