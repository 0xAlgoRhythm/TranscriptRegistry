/**
 * Loads environment variables before any other module reads them. Import this first.
 * Looks for backend/.env (and the repository root .env as a fallback), from both source and dist/.
 * With NODE_ENV=production it then refuses to start on an unsafe configuration (see config.ts).
 */
import dotenv from "dotenv"
import path from "path"
import { fileURLToPath } from "url"
import { assertProductionConfig } from "./config.js"

const here = path.dirname(fileURLToPath(import.meta.url))
for (const rel of ["../.env", "../../.env", "../../../.env"]) dotenv.config({ path: path.resolve(here, rel) })

assertProductionConfig(process.env)
