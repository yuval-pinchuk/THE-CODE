/**
 * 3-gold solved lines must update notes storage / Solve seed / crossed digits
 * even when DeductionMatrix is not mounted (player is on History).
 */
import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { after, before, describe, test } from "node:test";
import { build } from "esbuild";
import { Window } from "happy-dom";
import {
  applySolvedLines,
  emptyNotes,
  parseNotes,
  toggleDigit,
  type NotesState,
  type SolvedLine,
} from "../client/src/notesBoard.ts";

const KEY = "ofiny_notes_test_solved_sync";
const line: SolvedLine = {
  id: "guess-3gold-1",
  axis: "row",
  index: 0,
  values: [4, 5, 6],
};

type SyncHelpers = {
  syncSolvedLinesToStorage: (
    storageKey: string,
    solvedLines: SolvedLine[],
  ) => { notes: NotesState; changed: boolean };
  deductionSolveSeed: (
    storageKey: string,
    solvedLines?: SolvedLine[],
  ) => (number | null)[][];
  readCrossed: (
    storageKey: string,
    solvedLines?: SolvedLine[],
  ) => boolean[][][] | null;
  safeLocalStorage: Storage;
};

const priorGlobals: Array<[string, PropertyDescriptor | undefined]> = [];

function installWindow() {
  const win = new Window({ url: "https://localhost/" });
  for (const name of ["window", "document", "localStorage"] as const) {
    priorGlobals.push([name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  }
  Object.defineProperty(globalThis, "window", { configurable: true, value: win });
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: win.document,
  });
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get: () => win.localStorage,
  });
  return win;
}

function restoreGlobals() {
  for (const [name, desc] of priorGlobals.splice(0)) {
    if (desc) Object.defineProperty(globalThis, name, desc);
    else Reflect.deleteProperty(globalThis, name);
  }
}

function installThrowingLocalStorage(mode: "get" | "set" | "access") {
  const memory = new Map<string, string>();
  const area: Storage = {
    get length() {
      return memory.size;
    },
    clear() {
      memory.clear();
    },
    getItem(key: string) {
      if (mode === "get") throw new DOMException("getItem blocked", "SecurityError");
      return memory.has(key) ? memory.get(key)! : null;
    },
    setItem(key: string, value: string) {
      if (mode === "set") throw new DOMException("setItem quota", "QuotaExceededError");
      memory.set(key, String(value));
    },
    removeItem(key: string) {
      memory.delete(key);
    },
    key(index: number) {
      return [...memory.keys()][index] ?? null;
    },
  };
  const getter = () => {
    if (mode === "access") {
      throw new DOMException(
        "Failed to read the 'localStorage' property from 'Window'",
        "SecurityError",
      );
    }
    return area;
  };
  Object.defineProperty(window, "localStorage", { configurable: true, get: getter });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get: getter });
}

describe("syncSolvedLinesToStorage without DeductionMatrix", () => {
  let win: Window;
  let helpers: SyncHelpers;
  let bundlePath: string;

  before(async () => {
    win = installWindow();
    const repoRoot = path.join(import.meta.dirname, "..");
    bundlePath = path.join(import.meta.dirname, ".solved-lines-sync-entry.mjs");
    await build({
      stdin: {
        contents: `
          export {
            syncSolvedLinesToStorage,
            deductionSolveSeed,
            readCrossed,
          } from "./client/src/components/DeductionMatrix.tsx";
          export { safeLocalStorage } from "./client/src/safeStorage.ts";
        `,
        resolveDir: repoRoot,
        sourcefile: "solved-lines-sync-entry.tsx",
        loader: "tsx",
      },
      bundle: true,
      format: "esm",
      platform: "browser",
      target: "es2022",
      outfile: bundlePath,
      jsx: "automatic",
      alias: { "@shared": path.join(repoRoot, "shared") },
      external: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime"],
    });
    helpers = (await import(pathToFileURL(bundlePath).href)) as SyncHelpers;
  });

  after(async () => {
    restoreGlobals();
    await win.happyDOM.close();
    await rm(bundlePath, { force: true });
  });

  test("applies a 3-gold line to storage, crosses those digits, and seeds Solve", () => {
    const { syncSolvedLinesToStorage, deductionSolveSeed, readCrossed, safeLocalStorage } =
      helpers;
    safeLocalStorage.removeItem(KEY);
    const { notes, changed } = syncSolvedLinesToStorage(KEY, [line]);
    assert.equal(changed, true);
    assert.deepEqual(notes.locked[0], [4, 5, 6]);
    assert.equal(notes.appliedSolvedIds.includes(line.id), true);

    // Digits 4/5/6 are crossed in cells that are not their locked home.
    assert.equal(notes.crossed[1][0][3], true); // 4 in A-Y
    assert.equal(notes.crossed[1][1][4], true); // 5 in B-Y
    assert.equal(notes.crossed[2][2][5], true); // 6 in C-Z

    const stored = parseNotes(JSON.parse(safeLocalStorage.getItem(KEY) ?? "null"));
    assert.deepEqual(stored.locked[0], [4, 5, 6]);
    assert.deepEqual(stored.appliedSolvedIds, [line.id]);

    const seed = deductionSolveSeed(KEY, [line]);
    assert.deepEqual(seed[0], [4, 5, 6]);
    assert.deepEqual(seed[1], [null, null, null]);

    const crossed = readCrossed(KEY, [line]);
    assert.ok(crossed);
    assert.equal(crossed![1][0][3], true);
    assert.equal(crossed![0][0][3], false); // locked cell keeps its digit uncrossed
  });

  test("preserves manual crosses/locks and is idempotent on remount apply", () => {
    const { syncSolvedLinesToStorage, safeLocalStorage } = helpers;
    safeLocalStorage.removeItem(KEY);
    let manual = emptyNotes();
    manual = toggleDigit(manual, 2, 0, 0).notes; // cross 1 in A-Z
    assert.equal(manual.crossed[2][0][0], true);
    safeLocalStorage.setItem(KEY, JSON.stringify(manual));

    const first = syncSolvedLinesToStorage(KEY, [line]);
    assert.equal(first.changed, true);
    assert.equal(first.notes.crossed[2][0][0], true, "manual cross kept");
    assert.deepEqual(first.notes.locked[0], [4, 5, 6]);

    const second = syncSolvedLinesToStorage(KEY, [line]);
    assert.equal(second.changed, false);

    // Same as DeductionMatrix mounting and running applySolvedLines again.
    const remount = applySolvedLines(second.notes, [line]);
    assert.equal(remount, second.notes);
    assert.equal(remount.crossed[2][0][0], true);
    assert.deepEqual(remount.locked[0], [4, 5, 6]);
  });

  test("deductionSolveSeed still returns 3-gold digits when localStorage throws", () => {
    const { syncSolvedLinesToStorage, deductionSolveSeed, readCrossed, safeLocalStorage } =
      helpers;
    safeLocalStorage.removeItem(KEY);
    installThrowingLocalStorage("access");
    try {
      assert.equal(safeLocalStorage.getItem(KEY), null);
      const seed = deductionSolveSeed(KEY, [line]);
      assert.deepEqual(seed[0], [4, 5, 6]);

      const { notes, changed } = syncSolvedLinesToStorage(KEY, [line]);
      assert.equal(changed, true);
      assert.deepEqual(notes.locked[0], [4, 5, 6]);
      // Save is a no-op when storage is blocked; seed still works from solvedLines.
      assert.deepEqual(deductionSolveSeed(KEY, [line])[0], [4, 5, 6]);
      assert.deepEqual(readCrossed(KEY, [line])?.[0]?.[0]?.[3], false);
    } finally {
      Object.defineProperty(globalThis, "localStorage", {
        configurable: true,
        get: () => win.localStorage,
      });
      Object.defineProperty(window, "localStorage", {
        configurable: true,
        get: () => win.localStorage,
      });
    }
  });

  test("deductionSolveSeed survives throwing setItem after a successful apply", () => {
    const { syncSolvedLinesToStorage, deductionSolveSeed, safeLocalStorage } = helpers;
    safeLocalStorage.removeItem(KEY);
    installThrowingLocalStorage("set");
    try {
      const { notes, changed } = syncSolvedLinesToStorage(KEY, [line]);
      assert.equal(changed, true);
      assert.deepEqual(notes.locked[0], [4, 5, 6]);
      // Nothing persisted, but synchronous seed with solvedLines still works.
      assert.equal(safeLocalStorage.getItem(KEY), null);
      assert.deepEqual(deductionSolveSeed(KEY, [line])[0], [4, 5, 6]);
    } finally {
      Object.defineProperty(globalThis, "localStorage", {
        configurable: true,
        get: () => win.localStorage,
      });
      Object.defineProperty(window, "localStorage", {
        configurable: true,
        get: () => win.localStorage,
      });
    }
  });
});
