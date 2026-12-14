import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { test } from "node:test";
import { appleAppSiteAssociation } from "../server/appleAppSiteAssociation.ts";

const expected = {
  applinks: {
    details: [
      {
        appIDs: ["TEAMID.com.yuvalpinchuk.ninelock"],
        components: [
          {
            "?": { room: "????" },
            comment: "room invite links",
          },
        ],
      },
    ],
  },
};

test("association file defaults and env overrides", () => {
  assert.deepEqual(appleAppSiteAssociation({}), expected);
  assert.deepEqual(appleAppSiteAssociation({ APPLE_TEAM_ID: "  ", APPLE_BUNDLE_ID: "" }), expected);
  const custom = appleAppSiteAssociation({
    APPLE_TEAM_ID: "ABCDE12345",
    APPLE_BUNDLE_ID: "com.example.game",
  });
  assert.deepEqual(custom.applinks.details[0].appIDs, ["ABCDE12345.com.example.game"]);
});

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function freePort(): Promise<number> {
  const probe = createServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const address = probe.address();
  if (!address || typeof address === "string") throw new Error("no port");
  await new Promise((resolve) => probe.close(resolve));
  return address.port;
}

test("GET /.well-known/apple-app-site-association is JSON and not redirected", async () => {
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ["dist/server/index.js"], {
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: "production",
      WEB_ORIGIN: "",
      PUBLIC_HOST: "nine-lock.fly.dev",
      RENDER_EXTERNAL_URL: "",
      APPLE_TEAM_ID: "ABCDE12345",
      APPLE_BUNDLE_ID: "",
    },
    stdio: ["ignore", "ignore", "inherit"],
  });
  try {
    const path = "/.well-known/apple-app-site-association";
    let response: Response | undefined;
    for (let i = 0; i < 100; i += 1) {
      try {
        response = await fetch(url + path, { redirect: "manual" });
        break;
      } catch {
        if (server.exitCode !== null) throw new Error("Test server exited");
        if (i === 99) throw new Error("Test server did not start");
        await delay(50);
      }
    }
    if (!response) throw new Error("no response");
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("location"), null);
    assert.match(response.headers.get("content-type") ?? "", /^application\/json\b/);
    const body = await response.json();
    assert.deepEqual(body.applinks.details[0].appIDs, ["ABCDE12345.com.yuvalpinchuk.ninelock"]);
    assert.deepEqual(body.applinks.details[0].components[0]["?"], { room: "????" });
    assert.equal(JSON.stringify(body).includes("<html"), false);

    const alias = await fetch(url + "/apple-app-site-association", { redirect: "manual" });
    const aliasText = await alias.text();
    assert.equal(aliasText.includes('"applinks"'), false);
  } finally {
    if (server.exitCode === null) {
      const exited = once(server, "exit");
      server.kill();
      await exited;
    }
  }
});
