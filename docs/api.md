# GFH Awards — HTTP API contract

Backend: Phoenix (Elixir). Frontend: Effect UI SPA served by Phoenix from `/` (all non-/api, non-/auth paths return index.html).
All JSON. Session is an HttpOnly cookie set by Phoenix. Mutating requests (POST/PUT/PATCH/DELETE) must send header `x-csrf-token` with the value from `GET /api/me` → `csrf_token`.
Errors: `{ "error": { "code": "not_found" | "forbidden" | "unauthorized" | "invalid" | "closed" | "ineligible", "message": "Human text", "details": {...}? } }` with matching HTTP status.
Timestamps: ISO-8601 UTC strings. Discord ids: strings.

## Shared shapes

Member:
{ "id": "123", "username": "dillon", "display_name": "Dillon", "avatar_url": "https://cdn.discordapp.com/...png" | null,
  "roles": [{ "id": "1", "name": "Regular", "color": "#e67e22" | null }], "joined_at": iso | null, "is_bot": false, "in_guild": true }

Rule:
{ "id": 1, "scope": "season" | "award", "season_id": 1, "award_id": 3 | null, "kind": "voter" | "nominee" | "weight",
  "name": "Members 30+ days", "expression": "voter.days_in_server >= 30", "message": "You need 30 days in the server.", "enabled": true, "position": 0 }

Season:
{ "id": 1, "slug": "gfh-2026", "title": "GFH Awards 2026", "description": "markdown", "status": "draft"|"nominating"|"voting"|"closed"|"published",
  "nominations_open_at": iso|null, "nominations_close_at": iso|null, "voting_open_at": iso|null, "voting_close_at": iso|null,
  "results_visibility": "live" | "after_close" | "published", "banner_emoji": "🏆",
  "stats": { "awards": 12, "voters": 40, "ballots": 300, "nominations": 120 } }

Award:
{ "id": 3, "season_id": 1, "slug": "funniest", "title": "Funniest Member", "description": "markdown", "emoji": "😂", "position": 0,
  "method": "plurality" | "ranked" | "approval" | "score" | "tier" | "text",
  "ranked_mode": "irv" | "borda",   // ranked only: instant-runoff (default) or Borda count (N - rank points, N = number of nominees ranked on any ballot)
  "max_choices": 3,              // approval: max picks; ranked: max ranks; text: max answers per voter; plurality: 1; score/tier: ignored
  "score_max": 5,                // score method only (1..score_max)
  "tiers": [{ "key": "S", "label": "S", "points": 5, "color": "#ff7f7f" }, ...],   // tier method only; ordered best first. Default S5 A4 B3 C2 D1 F0
  "text_max_length": 200,        // text method + write-in entries: max characters per answer
  "nominee_type": "member" | "entry" | "mixed",   // member = server members; entry = free-text write-ins (quotes, memes, moments); mixed = both
  "nominee_source": "any_member" | "nominations" | "fixed" | "open",
      // any_member: every eligible member is on the ballot (member type)
      // nominations: members/entries nominated in the nominating phase (min_nominations applies)
      // fixed: admin picks nominees (members and/or entries)
      // open: like any_member, plus voters may write in new entries directly on the ballot (entry/mixed types)
  "min_nominations": 1,          // nominations source: nominees with fewer are not on the ballot
  "nominations_per_voter": 3,
  "allow_self_vote": false, "allow_self_nomination": false,
  "stats": { "nominees": 8, "ballots": 30, "nominations": 25 },
  "me": { "can_vote": true, "can_nominate": true, "can_add_entry": false, "reasons": ["You need 30 days in the server."], "weight": 1.0,
          "ballot": Ballot | null, "my_nominations": ["123"] } }   // "me" only when logged in

Nominee ids: a member's Discord id ("123") or a write-in entry "entry:42".
Entry: { "id": 42, "text": "the 3am cheese incident", "created_by": Member | null, "created_at": iso, "members": [Member] }
  // members: the people a write-in is about, like both halves of a couple. A write-in linked to exactly the
  // same people as an existing one is the same entry, whatever its wording.

Choice: { "nominee_id": "123" | "entry:42" | null, "rank": 1 | null, "score": 4 | null, "tier": "S" | null, "text": "string" | null }
Ballot: { "award_id": 3, "choices": [Choice], "weight": 1.0, "updated_at": iso }
  plurality: exactly 1 choice. ranked: ordered list, rank 1..n. approval: up to max_choices, rank ignored.
  score: every choice has score 1..score_max.
  tier: every choice has "tier" = one of award.tiers[].key; voters don't have to place everyone (unplaced = no points).
  text: no nominee_id; 1..max_choices choices each with "text" (trimmed, 1..text_max_length chars). Answers are grouped case/space/punctuation-insensitively in results.
  write-ins (nominee_source "open" with entry/mixed type): a choice may send { "text": "new entry" } with no nominee_id;
    the server creates or reuses the matching entry and the stored ballot has its "entry:<id>".

Nominee: { "id": "123" | "entry:42", "kind": "member" | "entry", "member": Member | null, "entry": Entry | null, "nominations": 4, "eligible": true, "ineligible_reason": null | "string",
           "reasons": [{ "by": Member, "text": "he is so funny", "at": iso }] }

Results:
{ "award_id": 3, "method": "ranked", "visible": true, "total_ballots": 30, "total_weight": 31.5,
  "standings": [{ "nominee_id": "123", "kind": "member" | "entry", "member": Member | null, "entry": Entry | null,
                  "points": 12.5, "votes": 10, "share": 0.41, "rank": 1,
                  "tiers": { "S": 3.0, "A": 1.0 } | null,      // tier method: weighted placements per tier key
                  "average_tier": "A" | null }],             // tier method: tier nearest the weighted mean points
  "winners": ["123"],
  "rounds": [ { "round": 1, "tallies": [{ "nominee_id": "123", "points": 10.0 }], "eliminated": ["999"] } ],   // ranked IRV only, else []
  "answers": [{ "text": "Dillon", "variants": ["dillon", "Dillon!"], "count": 7, "points": 7.5, "share": 0.3, "rank": 1 }]   // text method only, else []
}
For the text method "standings" is [] and "winners" holds the winning answer texts.
When not visible: { "award_id": 3, "visible": false, "reveal": "after_close" | "published" }

Admins always get the tally. `admin_only: true` marks one members can't see yet, with `reveal` saying when they will. The award page keeps it behind a "Show results" button.

## Response headers

Every response, API or page, carries what served it:

| Header | Example |
| --- | --- |
| `x-powered-by` | `Phoenix/1.8.19 Elixir/1.19.7` |
| `x-runtime` | `Erlang/OTP 28 (ERTS 16.4.0.9)` |
| `x-http-server` | `Bandit/1.16.0` |
| `x-database` | `PostgreSQL via Ecto/3.15.0 Postgrex/0.23.1` |
| `x-jobs` | `Oban/2.24.3` |
| `x-app` | `gfh-awards/0.1.0` |
| `x-commit`, `x-branch`, `x-deployment-id`, `x-replica-id`, `x-region`, `x-environment` | From Railway, when set |
| `x-node`, `x-schedulers` | The BEAM node and its online schedulers |
| `x-request-id` | One id per request, also in the logs |
| `x-route` | `SeasonController#index`, `static` or `none` |
| `x-viewer` | `guest`, `user`, `member` or `admin` |
| `x-response-time`, `x-db-time`, `x-db-queries` | `21.84ms`, `19.96ms`, `4` |
| `server-timing` | `db;dur=19.96;desc="4 queries", app;dur=1.88, total;dur=21.84`, shown in the browser's network timing tab |
| `x-uptime`, `x-beam-processes`, `x-beam-memory`, `x-beam-run-queue` | Live VM stats |

Plus `x-content-type-options: nosniff`, `x-frame-options: DENY`, `referrer-policy: strict-origin-when-cross-origin` and `x-permitted-cross-domain-policies: none`.

## Auth
GET  /auth/discord                → 302 to Discord OAuth (scope identify). Optional ?return_to=/path
GET  /auth/discord/callback       → sets session, 302 to return_to or /
POST /auth/logout                 → 204
GET  /api/me → { "user": null | { ...Member, "is_admin": true, "is_member": true }, "csrf_token": "...", "guild": { "id": "...", "name": "...", "icon_url": "..." } }
   is_member false = logged in but not in the server: can browse, cannot vote/nominate.

## Seasons & awards (public read, login for "me")
GET  /api/seasons                      → { "seasons": [Season] }   (drafts only for admins)
GET  /api/seasons/:slug                → { "season": Season, "awards": [Award], "rules": [Rule] }
GET  /api/awards/:id                   → { "award": Award, "season": Season, "nominees": [Nominee], "rules": [Rule] }
POST /api/awards/:id/nominations       body { "nominee_id": "123" | "entry:42", "reason": "optional text" }  or  { "text": "write-in entry", "member_ids": ["1", "2"], "reason": "..." } (entry/mixed types; member_ids optional, up to 10) → { "nominee": Nominee }
DELETE /api/awards/:id/nominations/:nominee_id → 204   (removes MY nomination)
PUT  /api/awards/:id/ballot            body { "choices": [{ "nominee_id": "123", "rank": 1, "score": null }] } → { "ballot": Ballot }
DELETE /api/awards/:id/ballot          → 204
GET  /api/awards/:id/results           → Results
GET  /api/seasons/:slug/results        → { "results": [Results] }   (every award)

## Members
GET /api/members?q=&role=&limit=50&offset=0  → { "members": [Member], "total": 120 }
GET /api/members/:id → { "member": Member, "stats": { "nominations_received": 9, "awards_won": 2, "votes_cast": 30 },
                         "wins": [{ "award": Award, "season": Season }], "nominations": [{ "award": Award, "count": 3 }] }
GET /api/roles → { "roles": [{ "id", "name", "color", "position", "member_count" }] }

## Insights (logged-in members)
GET /api/insights?season_id=1 →
{ "turnout": { "eligible": 80, "voted": 42 },
  "ballots_over_time": [{ "date": "2026-12-01", "count": 12 }],
  "activity_heatmap": [[0,...24 numbers], ... 7 rows Mon..Sun],     // ballot+nomination actions by weekday/hour (UTC)
  "top_nominees": [{ "member": Member, "nominations": 12 }],
  "top_voters": [{ "member": Member, "ballots": 12 }],
  "award_participation": [{ "award_id": 3, "title": "...", "emoji": "😂", "ballots": 30 }],
  "voting_blocs": [{ "a": Member, "b": Member, "similarity": 0.83, "shared_awards": 10 }],   // cosine similarity of ballots
  "member_growth": [{ "month": "2026-01", "joins": 5, "total": 90 }],
  "role_distribution": [{ "role": { "id","name","color" }, "members": 30 }] }

## Analytics ingestion
POST /api/events  body { "events": [{ "type": "page_view" | "click" | "...", "path": "/awards/3", "props": {...}, "at": iso }] } → 202
  The client batches and sends with navigator.sendBeacon on pagehide. Session id cookie is set by server.

## Admin (is_admin)
POST   /api/admin/seasons                 body Season fields (no id/stats) → { "season": Season }
PATCH  /api/admin/seasons/:id             partial → { "season": Season }
DELETE /api/admin/seasons/:id             → 204
POST   /api/admin/seasons/:id/awards      body Award fields → { "award": Award }
PATCH  /api/admin/awards/:id              partial → { "award": Award }
DELETE /api/admin/awards/:id              → 204
POST   /api/admin/seasons/:id/awards/order  body { "ids": [3,1,2] } → 204
POST   /api/admin/awards/:id/nominees     body { "nominee_id": "123" } or { "text": "entry text", "member_ids": ["1", "2"] } (fixed list) → { "nominee": Nominee }
PUT    /api/admin/entries/:id/members     body { "member_ids": ["1", "2"] } → { "entry": Entry }   (replaces who a write-in is linked to)
DELETE /api/admin/entries/:id             → 204   (hide an abusive write-in everywhere; its votes stop counting)
DELETE /api/admin/awards/:id/nominees/:nominee_id → 204
GET    /api/admin/rules?season_id=1       → { "rules": [Rule] }
POST   /api/admin/rules                   body Rule fields → { "rule": Rule }    (422 with details.position on parse error)
PATCH  /api/admin/rules/:id               → { "rule": Rule }
DELETE /api/admin/rules/:id               → 204
POST   /api/admin/rules/test  body { "kind": "voter"|"nominee"|"weight", "expression": "...", "award_id": 3 | null, "season_id": 1, "voter_id": "123"|null }
   → { "ok": true, "error": null | { "message": "...", "position": 14 },
       "summary": { "evaluated": 120, "passed": 80, "failed": 38, "errors": 2 },
       "results": [{ "member": Member, "value": true | 1.5 | "...", "passed": true, "error": null }] }   // first 200
   For nominee rules, "voter" = voter_id (or the admin). For voter/weight rules, each member is evaluated as the voter.
GET    /api/admin/rules/reference         → { "variables": [{ "name": "voter.days_in_server", "type": "number", "doc": "..." }], "functions": [{ "name": "has_role", "signature": "has_role(member, name)", "doc": "..." }], "examples": [{ "kind","expression","doc" }] }
GET    /api/admin/sync                    → { "runs": [{ "id", "started_at", "finished_at", "status", "members_seen", "joins", "leaves", "changes", "error" }] }
POST   /api/admin/sync                    → 202 (enqueue member sync)
GET    /api/admin/datasets                → { "datasets": [{ "name": "ballots", "rows": 300, "columns": [{ "name", "type" }], "description": "..." }] }
GET    /api/admin/export/:name.csv | .ndjson   → streamed file download
GET    /api/admin/users                   → { "users": [{ ...Member, "last_login_at", "login_count", "is_admin" }] }

## Rule language (for the editor's help panel and syntax highlighting)
Literals: 12, 1.5, "text", true, false, null, [1, 2]
Variables: voter.*, nominee.*, award.*, season.*, now
Nominee also has: kind ("member" | "entry"), text (entry text, else null). For entries every member field is null.
Member fields: id, username, display_name, nick, roles (list of role names), role_ids, joined_at, days_in_server, account_age_days, is_bot, is_booster, boosting_days, nominations (count in this award), ballots_cast (this season), logins
Operators: and or not  == != < <= > >=  in  not in  + - * /  %  ( )  if A then B else C
Functions: has_role(m, "Name"), has_any_role(m, ["A","B"]), len(x), lower(s), upper(s), contains(x, y), starts_with(s, p), ends_with(s, p), days_since(t), min(a,b), max(a,b), abs(x), round(x), clamp(x, lo, hi), matches(s, "regex")
Kinds: voter → truthy means may vote/nominate. nominee → truthy means may be nominated/receive votes. weight → number multiplier for a ballot (all weight rules multiply; default 1).
