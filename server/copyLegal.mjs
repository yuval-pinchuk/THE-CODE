import { cpSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dest = path.join(root, "dist/server/legal");
mkdirSync(dest, { recursive: true });
for (const name of ["privacy-policy.md", "terms-of-service.md", "play-data-safety-draft.md"]) {
  cpSync(path.join(root, "docs/legal", name), path.join(dest, name));
}
