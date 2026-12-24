#!/usr/bin/env python3
"""GB-21 schema/query verification — adapted from Prodmon handoff schema-test.py."""
import datetime
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
db = sqlite3.connect(":memory:")
db.executescript((ROOT / "server/db/schema.sql").read_text())
# Idempotent twice (indexes already in schema.sql)
indexes = """
CREATE INDEX IF NOT EXISTS ix_mse_user_ended ON match_stat_events(user_id, ended_at);
CREATE INDEX IF NOT EXISTS ix_daily_user_date ON daily_attempts(user_id, daily_date) WHERE status = 'solved';
"""
db.executescript(indexes)
db.executescript(indexes)
print("sqlite", sqlite3.sqlite_version, "applied twice OK")
print(
    [
        r[0]
        for r in db.execute(
            "select name from sqlite_master where type='index' and name in ('ix_mse_user_ended','ix_daily_user_date') order by name"
        )
    ]
)

DAY = 86400000
ws = int(datetime.datetime(2026, 12, 20, tzinfo=datetime.timezone.utc).timestamp() * 1000)
we = ws + 7 * DAY
users = [
    ("me", "yuval"),
    ("a", "dana_12"),
    ("b", "omer_756"),
    ("c", "hani"),
    ("d", "noa_k"),
    ("e", "hidden_guy"),
    ("g", None),
    ("x", "blocked_x"),
    ("z", "stranger"),
]
for uid, h in users:
    db.execute(
        "insert into users(id,token_hash,handle,handle_lower,created_at,last_seen_at) values(?,?,?,?,?,?)",
        (uid, "t" + uid, h, h.lower() if h else None, ws, ws),
    )
for f in ["a", "b", "c", "d", "e", "g", "x"]:
    db.execute(
        "insert into friendships(id,requester_id,addressee_id,status,created_at) values(?,?,?,?,?)",
        ("f" + f, "me", f, "accepted", ws),
    )
db.execute(
    "insert into friendships(id,requester_id,addressee_id,status,created_at) values('fp','me','z','pending',?)",
    (ws,),
)
db.execute("insert into blocks(blocker_id,blocked_id,created_at) values('x','me',?)", (ws,))
db.execute("insert into user_privacy(user_id,stats_public,updated_at) values('e',0,?)", (ws,))

n = [0]


def ev(u, mode, outcome, rank, at, applied=True):
    n[0] += 1
    db.execute(
        "insert into match_stat_events(match_id,user_id,mode,outcome,rank,started_at,ended_at,applied_at) values(?,?,?,?,?,?,?,?)",
        (f"m{n[0]}", u, mode, outcome, rank, at - 1000, at, at if applied else None),
    )


H = 3600000
ev("me", "computer", "solved", None, ws + H)
ev("me", "computer", "solved", None, ws + 2 * H)
ev("me", "multiplayer", "solved", 1, ws + 3 * H)
ev("me", "multiplayer", "solved", 2, ws + 4 * H)
ev("me", "computer", "unsolved", None, ws + 5 * H)
ev("me", "multiplayer", "abandoned", None, ws + 6 * H)
ev("me", "computer", "solved", None, ws - H)
ev("me", "computer", "solved", None, ws + 7 * H, applied=False)
for i in range(5):
    ev("a", "computer", "solved", None, ws + (10 + i) * H)
for i in range(3):
    ev("b", "multiplayer", "solved", 1, ws + (20 + i) * H)
ev("b", "computer", "unsolved", None, ws + 24 * H)
for i in range(3):
    ev("c", "computer", "solved", None, ws + (30 + i) * H)
for i in range(3):
    ev("c", "multiplayer", "unsolved", None, ws + (34 + i) * H)
for i in range(2):
    ev("d", "computer", "unsolved", None, ws + (40 + i) * H)
for i in range(9):
    ev("g", "computer", "solved", None, ws + (50 + i) * H)
for i in range(4):
    ev("e", "computer", "solved", None, ws + (60 + i) * H)
for i in range(8):
    ev("x", "computer", "solved", None, ws + (70 + i) * H)
for i in range(8):
    ev("z", "computer", "solved", None, ws + (70 + i) * H)


def daily(u, date, ms, g):
    db.execute(
        "insert into daily_attempts(user_id,daily_date,challenge_no,status,started_at,finished_at,solve_ms,guesses_count,reward_base) values(?,?,?,?,?,?,?,?,15)",
        (u, date, 40, "solved", ws, ws + ms, ms, g),
    )


daily("me", "2026-12-22", 78000, 5)
daily("c", "2026-12-21", 95000, 6)
daily("b", "2026-12-23", 60000, 4)

# Exact handoff query (avatar_json omitted from final SELECT — same ORDER BY)
Q = """
WITH members(user_id) AS (
  SELECT :me
  UNION
  SELECT CASE WHEN requester_id = :me THEN addressee_id ELSE requester_id END
    FROM friendships
   WHERE status = 'accepted' AND (requester_id = :me OR addressee_id = :me)
),
eligible AS (
  SELECT m.user_id, u.handle, u.avatar_json,
         CASE WHEN m.user_id = :me OR COALESCE(p.stats_public, 1) = 1 THEN 1 ELSE 0 END AS visible
    FROM members m
    JOIN users u ON u.id = m.user_id
    LEFT JOIN user_privacy p ON p.user_id = m.user_id
   WHERE u.deleted_at IS NULL
     AND (m.user_id = :me OR u.handle IS NOT NULL)
     AND NOT EXISTS (SELECT 1 FROM blocks b
                      WHERE (b.blocker_id = :me AND b.blocked_id = m.user_id)
                         OR (b.blocker_id = m.user_id AND b.blocked_id = :me))
),
wk AS (
  SELECT e.user_id,
         SUM(CASE WHEN s.outcome = 'solved' AND (s.mode = 'computer' OR s.rank = 1) THEN 1 ELSE 0 END) AS wins,
         SUM(CASE WHEN s.outcome <> 'pending' THEN 1 ELSE 0 END) AS games
    FROM eligible e
    LEFT JOIN match_stat_events s
      ON s.user_id = e.user_id AND s.ended_at >= :ws AND s.ended_at < :we AND s.applied_at IS NOT NULL
   GROUP BY e.user_id
),
dl AS (
  SELECT e.user_id, MIN(d.solve_ms) AS best_daily_ms
    FROM eligible e
    JOIN daily_attempts d ON d.user_id = e.user_id
   WHERE d.status = 'solved' AND d.daily_date >= :wsd AND d.daily_date < :wed
   GROUP BY e.user_id
)
SELECT e.user_id, e.handle, e.visible,
       CASE WHEN e.visible = 1 THEN COALESCE(wk.wins, 0) END AS wins,
       CASE WHEN e.visible = 1 THEN COALESCE(wk.games, 0) END AS games,
       CASE WHEN e.visible = 1 THEN dl.best_daily_ms END AS best_daily_ms
  FROM eligible e
  LEFT JOIN wk ON wk.user_id = e.user_id
  LEFT JOIN dl ON dl.user_id = e.user_id
 ORDER BY e.visible DESC,
          CASE WHEN e.visible = 1 THEN COALESCE(wk.wins, 0) ELSE 0 END DESC,
          CASE WHEN e.visible = 1 THEN COALESCE(wk.games, 0) ELSE 0 END ASC,
          CASE WHEN e.visible = 1 THEN (dl.best_daily_ms IS NULL) ELSE 0 END ASC,
          CASE WHEN e.visible = 1 THEN dl.best_daily_ms END ASC,
          e.handle ASC
"""


def run(viewer):
    return db.execute(
        Q, {"me": viewer, "ws": ws, "we": we, "wsd": "2026-12-20", "wed": "2026-12-27"}
    ).fetchall()


rows = run("me")
for r in rows:
    print(r)

handles = [r[1] for r in rows]
expected = ["dana_12", "omer_756", "yuval", "hani", "noa_k", "hidden_guy"]
if handles != expected:
    print("ORDER FAIL", handles, file=sys.stderr)
    sys.exit(1)
# hidden last: visible=0, wins/games NULL
assert rows[-1][1] == "hidden_guy" and rows[-1][2] == 0 and rows[-1][3] is None and rows[-1][4] is None
# D2: omer before yuval (fewer games)
assert handles.index("omer_756") < handles.index("yuval")
print("order OK", handles)
print("--- plan")
for r in db.execute(
    "EXPLAIN QUERY PLAN " + Q,
    {"me": "me", "ws": ws, "we": we, "wsd": "2026-12-20", "wed": "2026-12-27"},
):
    print(r[-1])
print("schema-test PASS")
