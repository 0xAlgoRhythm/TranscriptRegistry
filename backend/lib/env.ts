/**
 * Loads environment variables before any other module reads them. Import this first.
 * Looks for backend/.env (and the repository root .env as a fallback), from both source and dist/.
 */
import dotenv from "dotenv"
import path from "path"
import { fileURLToPath } from "url"

const here = path.dirname(fileURLToPath(import.meta.url))
for (const rel of ["../.env", "../../.env", "../../../.env"]) dotenv.config({ path: path.resolve(here, rel) })
