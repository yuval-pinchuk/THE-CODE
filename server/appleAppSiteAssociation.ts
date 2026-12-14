const DEFAULT_APPLE_TEAM_ID = "TEAMID";
const DEFAULT_APPLE_BUNDLE_ID = "com.yuvalpinchuk.ninelock";

export interface AppleAppSiteAssociation {
  applinks: {
    details: Array<{
      appIDs: string[];
      components: Array<{
        "?": { room: "????" };
        comment: string;
      }>;
    }>;
  };
}

function envOrDefault(env: NodeJS.ProcessEnv, name: string, fallback: string): string {
  const value = env[name]?.trim();
  return value ? value : fallback;
}

/**
 * iOS Universal Links for room invites.
 * client/src/roomUrl.ts writes https://<host>/?room=1234 (exactly four digits).
 * Apple's "?" matches one character, so "????" matches that query value.
 * The host is not in this file; the association is served from whichever host is live.
 */
export function appleAppSiteAssociation(env: NodeJS.ProcessEnv = process.env): AppleAppSiteAssociation {
  const teamId = envOrDefault(env, "APPLE_TEAM_ID", DEFAULT_APPLE_TEAM_ID);
  const bundleId = envOrDefault(env, "APPLE_BUNDLE_ID", DEFAULT_APPLE_BUNDLE_ID);
  return {
    applinks: {
      details: [
        {
          appIDs: [`${teamId}.${bundleId}`],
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
}
