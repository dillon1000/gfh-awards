# GFH Awards

Members-only awards for the GFH Discord server. People log in with Discord, admins create seasons and awards, and members nominate and vote. Every action is kept so you can analyse it later.

- `server/`: Phoenix (Elixir) API with Ecto/Postgres and Oban. It handles member sync, rules, voting, tallies, analytics and exports.
- `web/`: Effect UI frontend that uses Frame UI components ported from React.
- `docs/api.md`: HTTP contract between the two.

## Ballot types

plurality, approval, score, ranked choice (instant runoff or Borda), tier list (custom tiers and points), and free-text answers. Nominees can be server members, free-text write-ins (quotes, memes, moments), or both.

## Rules

Expressions are evaluated on every request. For example, `voter.days_in_server >= 30 and not has_role(voter, "Muted")` limits who can vote. Nominee rules decide who can be nominated, and weight rules change how much a vote counts. The full reference is at `GET /api/admin/rules/reference`.

## Environment

| Variable | |
|---|---|
| `DATABASE_URL`, `SECRET_KEY_BASE`, `PHX_HOST`, `PUBLIC_URL` | standard Phoenix |
| `DISCORD_BOT_TOKEN` | used only to read guild roles and members |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | OAuth login |
| `DISCORD_GUILD_ID` | defaults to GFH |
| `ADMIN_DISCORD_IDS` | comma-separated; members with Administrator/Manage Server are admins too |

## Develop

```bash
cd server && mix setup && mix test && mix phx.server
cd web && npm i && npm run dev:mock
```

## License

MIT, see [LICENSE](LICENSE).
