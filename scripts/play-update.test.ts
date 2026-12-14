import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PlayInstallStatus,
  PlayUpdateAvailability,
  PlayUpdateSession,
  presentPlayUpdate,
  restartFlexibleUpdate,
  runPlayUpdateCheck,
  type PlayUpdateClient,
  type PlayUpdateInfo,
  type UpdateSurface,
} from "../client/src/playUpdate.ts";

type Mode = PlayUpdateInfo | Error | "hang";

function harness(mode: Mode) {
  const calls = { checks: 0, starts: 0, completes: 0 };
  const client: PlayUpdateClient = {
    getAppUpdateInfo() {
      calls.checks += 1;
      if (mode === "hang") return new Promise(() => {});
      if (mode instanceof Error) return Promise.reject(mode);
      return Promise.resolve(mode);
    },
    async startFlexibleUpdate() {
      calls.starts += 1;
    },
    async completeFlexibleUpdate() {
      calls.completes += 1;
    },
  };
  return { calls, client, session: new PlayUpdateSession() };
}

const available: PlayUpdateInfo = {
  updateAvailability: PlayUpdateAvailability.UPDATE_AVAILABLE,
  installStatus: PlayInstallStatus.UNKNOWN,
  flexibleUpdateAllowed: true,
};

const downloaded: PlayUpdateInfo = {
  updateAvailability: PlayUpdateAvailability.UPDATE_IN_PROGRESS,
  installStatus: PlayInstallStatus.DOWNLOADED,
  flexibleUpdateAllowed: true,
};

function run(
  h: ReturnType<typeof harness>,
  surface: UpdateSurface,
  platform = "android",
  timeoutMs = 1000,
) {
  return runPlayUpdateCheck({
    platform,
    surface,
    session: h.session,
    client: h.client,
    timeoutMs,
  });
}

function present(h: ReturnType<typeof harness>, surface: UpdateSurface, platform = "android") {
  return presentPlayUpdate({
    platform,
    surface,
    session: h.session,
    client: h.client,
  });
}

test("availability check fails, times out, or is not from Play: no prompt and no flexible start", async () => {
  const failed = harness(new Error("ERROR_APP_NOT_OWNED"));
  const failure = await run(failed, "home");
  assert.equal(failure.kind, "none");
  assert.equal(failed.calls.starts, 0);
  assert.equal(failed.calls.completes, 0);

  const notPlay = harness(new Error("GooglePlayServices are not available."));
  const missing = await run(notPlay, "home");
  assert.equal(missing.kind, "none");
  assert.equal(notPlay.calls.starts, 0);

  const hung = harness("hang");
  const timedOut = await run(hung, "home", "android", 30);
  assert.equal(timedOut.kind, "none");
  assert.equal(hung.calls.starts, 0);
  assert.equal(hung.calls.checks, 1);
  const again = await run(hung, "home", "android", 30);
  assert.equal(again.kind, "none");
  assert.equal(hung.calls.checks, 1);
});

test("web and any non-Android platform do nothing", async () => {
  const web = harness(available);
  const decision = await run(web, "home", "web");
  assert.equal(decision.kind, "none");
  assert.equal(web.calls.checks, 0);
  assert.equal(web.calls.starts, 0);

  const ios = harness(downloaded);
  const iosDecision = await run(ios, "home", "ios");
  assert.equal(iosDecision.kind, "none");
  assert.equal(ios.calls.checks, 0);
});

test("an available flexible update on the home screen starts the flexible flow", async () => {
  const h = harness(available);
  const decision = await run(h, "home");
  assert.equal(h.calls.checks, 1);
  assert.equal(h.calls.starts, 1);
  assert.equal(h.calls.completes, 0);
  assert.notEqual(decision.kind, "restart");

  const second = await run(h, "home");
  assert.equal(h.calls.checks, 1);
  assert.equal(h.calls.starts, 1);
  assert.equal(second.kind, "none");
});

test("a finished download on the home screen shows the restart prompt and does not install yet", async () => {
  const h = harness(downloaded);
  const decision = await run(h, "home");
  assert.equal(decision.kind, "restart");
  assert.equal(h.calls.starts, 0);
  assert.equal(h.calls.completes, 0);

  h.session.dismissRestart();
  const dismissed = await present(h, "home");
  assert.equal(dismissed.kind, "none");
  assert.equal(h.calls.completes, 0);
});

test("in a game, an available update and a finished download are deferred until home", async () => {
  const offer = harness(available);
  const deferredOffer = await run(offer, "away");
  assert.equal(deferredOffer.kind, "defer");
  if (deferredOffer.kind === "defer") assert.equal(deferredOffer.pending, "start-flexible");
  assert.equal(offer.calls.starts, 0);

  const onHome = await present(offer, "home");
  assert.equal(offer.calls.checks, 1);
  assert.equal(offer.calls.starts, 1);
  assert.notEqual(onHome.kind, "restart");

  const ready = harness(downloaded);
  const deferredReady = await run(ready, "away");
  assert.equal(deferredReady.kind, "defer");
  if (deferredReady.kind === "defer") assert.equal(deferredReady.pending, "restart");
  assert.equal(ready.calls.starts, 0);
  const restart = await present(ready, "home");
  assert.equal(restart.kind, "restart");
  assert.equal(ready.calls.starts, 0);
  assert.equal(ready.calls.completes, 0);
});

test("a download that finishes during a game waits for the home screen", async () => {
  const h = harness({
    updateAvailability: PlayUpdateAvailability.UPDATE_NOT_AVAILABLE,
    installStatus: PlayInstallStatus.UNKNOWN,
    flexibleUpdateAllowed: true,
  });
  const first = await run(h, "away");
  assert.equal(first.kind, "none");
  h.session.noteDownloadFinished();
  assert.equal(h.session.decision("away", "android").kind, "defer");
  const home = await present(h, "home");
  assert.equal(home.kind, "restart");
  assert.equal(h.calls.starts, 0);

  h.session.dismissRestart();
  h.session.noteDownloadFinished();
  assert.equal(h.session.decision("home", "android").kind, "none");
});

test("resume may check once more; a stale in-flight check cannot start an update", async () => {
  const h = harness(available);
  await run(h, "home");
  assert.equal(h.calls.starts, 1);
  h.session.arm();
  await run(h, "home");
  assert.equal(h.calls.checks, 2);
  assert.equal(h.calls.starts, 2);

  let resolveInfo: (info: PlayUpdateInfo) => void = () => {};
  let starts = 0;
  const session = new PlayUpdateSession();
  const client: PlayUpdateClient = {
    getAppUpdateInfo: () =>
      new Promise((resolve) => {
        resolveInfo = resolve;
      }),
    startFlexibleUpdate: async () => {
      starts += 1;
    },
    completeFlexibleUpdate: async () => {},
  };
  const pending = runPlayUpdateCheck({
    platform: "android",
    surface: "home",
    session,
    client,
    timeoutMs: 1000,
  });
  session.arm();
  resolveInfo(available);
  const stale = await pending;
  assert.equal(stale.kind, "stale");
  assert.equal(starts, 0);
});

test("flexible-not-allowed and an in-progress download do not start an update", async () => {
  const immediateOnly = harness({
    updateAvailability: PlayUpdateAvailability.UPDATE_AVAILABLE,
    installStatus: PlayInstallStatus.UNKNOWN,
    flexibleUpdateAllowed: false,
  });
  const skipped = await run(immediateOnly, "home");
  assert.equal(skipped.kind, "none");
  assert.equal(immediateOnly.calls.starts, 0);

  const downloading = harness({
    updateAvailability: PlayUpdateAvailability.UPDATE_IN_PROGRESS,
    installStatus: PlayInstallStatus.DOWNLOADING,
    flexibleUpdateAllowed: true,
  });
  const quiet = await run(downloading, "home");
  assert.equal(quiet.kind, "none");
  assert.equal(downloading.calls.starts, 0);
});

test("a failed install restart is swallowed", async () => {
  const ok = await restartFlexibleUpdate({
    getAppUpdateInfo: async () => available,
    startFlexibleUpdate: async () => {},
    completeFlexibleUpdate: async () => {
      throw new Error("low storage");
    },
  });
  assert.equal(ok, false);

  let completed = 0;
  const started = harness(downloaded);
  const shown = await run(started, "home");
  assert.equal(shown.kind, "restart");
  const installed = await restartFlexibleUpdate({
    ...started.client,
    completeFlexibleUpdate: async () => {
      completed += 1;
    },
  });
  assert.equal(installed, true);
  assert.equal(completed, 1);
});

test("two overlapping checks start the flexible flow at most once", async () => {
  const h = harness(available);
  const [first, second] = await Promise.all([run(h, "home"), run(h, "home")]);
  assert.equal(h.calls.checks, 1);
  assert.equal(h.calls.starts, 1);
  assert.notEqual(first.kind, "restart");
  assert.notEqual(second.kind, "restart");
});

test("a rejected flexible start does not throw or retry in the same launch", async () => {
  const calls = { checks: 0, starts: 0 };
  const session = new PlayUpdateSession();
  const client: PlayUpdateClient = {
    getAppUpdateInfo: async () => {
      calls.checks += 1;
      return available;
    },
    startFlexibleUpdate: async () => {
      calls.starts += 1;
      throw new Error("Not installed from Play");
    },
    completeFlexibleUpdate: async () => {},
  };
  const decision = await runPlayUpdateCheck({
    platform: "android",
    surface: "home",
    session,
    client,
    timeoutMs: 1000,
  });
  assert.notEqual(decision.kind, "restart");
  assert.equal(calls.starts, 1);
  await runPlayUpdateCheck({
    platform: "android",
    surface: "home",
    session,
    client,
    timeoutMs: 1000,
  });
  assert.equal(calls.checks, 1);
  assert.equal(calls.starts, 1);
});
