import { execSync } from "node:child_process"
import path from "node:path"

/** Reset the database to seed.json before the run. Override with E2E_RESET_CMD (runs from the repo root). */
export default function globalSetup() {
  const cmd = process.env.E2E_RESET_CMD ?? "docker compose exec -T api python -m app.seed --reset"
  execSync(cmd, { stdio: "inherit", cwd: path.resolve(__dirname, "../..") })
}
