/**
 * Gift-code admin CLI — compiled into dist/server/gift/cli.js and run with plain node
 * inside the production container:
 *   fly ssh console -C "npm run gift:create -- --coins 500 --max 50"
 */
import { openSocialDb } from "../db/index.js";
import { resolveSqlitePath } from "../db/path.js";
import {
  createGiftCode,
  disableGiftCode,
  formatGiftCodeGrouped,
  jerusalemEndOfDayMs,
  listGiftCodes,
} from "./codes.js";

function usage(cmd: string): never {
  const lines = {
    create: `Usage: npm run gift:create -- --coins <1-5000> [--max N] [--expires YYYY-MM-DD] [--note "..."] [--code XXXX]`,
    list: `Usage: npm run gift:list -- [--limit N]`,
    disable: `Usage: npm run gift:disable -- --code XXXX`,
  };
  console.error(lines[cmd as keyof typeof lines] ?? "gift:create | gift:list | gift:disable");
  process.exit(1);
}

function argValue(argv: string[], name: string): string | undefined {
  const idx = argv.indexOf(name);
  if (idx === -1) return undefined;
  return argv[idx + 1];
}

function hasFlag(argv: string[], name: string): boolean {
  return argv.includes(name);
}

function main(): void {
  const argv = process.argv.slice(2);
  const cmd = argv[0] ?? "create";
  const rest = argv.slice(1);

  if (hasFlag(rest, "--help") || hasFlag(argv, "--help")) usage(cmd);

  const dbPath = resolveSqlitePath();
  const db = openSocialDb(dbPath);

  try {
    if (cmd === "create") {
      const coinsRaw = argValue(rest, "--coins");
      if (!coinsRaw) usage("create");
      const coins = Number(coinsRaw);
      const maxRaw = argValue(rest, "--max");
      const maxRedemptions = maxRaw == null ? undefined : Number(maxRaw);
      const expiresRaw = argValue(rest, "--expires");
      const expiresAt =
        expiresRaw == null || expiresRaw === ""
          ? null
          : jerusalemEndOfDayMs(expiresRaw);
      const note = argValue(rest, "--note") ?? null;
      const code = argValue(rest, "--code");

      const result = createGiftCode(db, {
        coins,
        maxRedemptions,
        expiresAt,
        note,
        code,
      });
      if (!result.ok) {
        console.error(result.error);
        process.exit(1);
      }
      const row = result.row;
      console.log(
        [
          `code: ${formatGiftCodeGrouped(row.code)}`,
          `raw: ${row.code}`,
          `coins: ${row.coins}`,
          `kind: ${row.kind}`,
          `max: ${row.max_redemptions}`,
          `expires: ${row.expires_at == null ? "never" : new Date(row.expires_at).toISOString()}`,
          `note: ${row.note ?? ""}`,
        ].join("\n"),
      );
      return;
    }

    if (cmd === "list") {
      const limitRaw = argValue(rest, "--limit");
      const limit = limitRaw == null ? 50 : Number(limitRaw);
      const rows = listGiftCodes(db, limit);
      if (rows.length === 0) {
        console.log("(no gift codes)");
        return;
      }
      for (const row of rows) {
        console.log(
          [
            formatGiftCodeGrouped(row.code),
            `${row.coins}c`,
            row.kind,
            `${row.redeemed_count}/${row.max_redemptions}`,
            row.disabled ? "disabled" : "active",
            row.expires_at == null ? "never" : new Date(row.expires_at).toISOString(),
            row.note ?? "",
          ].join("\t"),
        );
      }
      return;
    }

    if (cmd === "disable") {
      const code = argValue(rest, "--code");
      if (!code) usage("disable");
      const result = disableGiftCode(db, code);
      if (!result.ok) {
        console.error(result.error);
        process.exit(1);
      }
      console.log(`disabled ${formatGiftCodeGrouped(result.row.code)}`);
      return;
    }

    usage(cmd);
  } finally {
    db.close();
  }
}

main();
