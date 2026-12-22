import { cpSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dest = path.join(root, "dist/server/db");
mkdirSync(dest, { recursive: true });
cpSync(path.join(root, "server/db/schema.sql"), path.join(dest, "schema.sql"));
