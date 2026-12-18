"""Loads what GFH Wrapped needs from a gfh-bot database into the awards database.

    uv run --with 'psycopg[binary]' scripts/load_bot.py <gfh-bot database url> <awards database url>

Reads reactions and voice sessions from the bot's event log, plus starboard, polls, markets and
casino tables, and replaces bot_reactions, bot_member_stats and bot_sources. The bot only logged
some of the year, so bot_sources records the span each kind of data covers.
"""

import json
import sys
import time
from collections import Counter, defaultdict
from datetime import timedelta

import psycopg

MAX_SESSION = timedelta(hours=8)

# Messages whose reactions were a test ("everyone react to this"), left out of every count.
EXCLUDED_MESSAGES = {"1486212498834067506", "1486214039473356870"}


def emoji_of(e):
    """Unicode emoji as themselves; the server's own as <:name:id>, or <a:name:id> when animated."""
    e = e or {}
    if e.get("id"):
        return f"<{'a' if e.get('animated') else ''}:{e.get('name') or '_'}:{e['id']}>"
    return e.get("name") or "?"


def reactions(src):
    """Reactions still standing: adds minus later removes, from the event log and the starboard."""
    standing = {}
    span = [None, None]
    with src.cursor(name="reactions") as cur:
        cur.itersize = 20000
        cur.execute("""
            SELECT "eventName", payload, "occurredAt" FROM "GuildEventLogEntry"
            WHERE "eventName" IN ('reaction.add', 'reaction.remove') ORDER BY "occurredAt"
        """)
        for name, p, at in cur:
            user = p.get("user") or {}
            r = p.get("reaction") or {}
            if user.get("bot") or not user.get("id") or not r.get("messageId"):
                continue
            key = (r["messageId"], user["id"], emoji_of(r.get("emoji")))
            if name == "reaction.add":
                standing[key] = at
            else:
                standing.pop(key, None)
            span[0] = span[0] or at
            span[1] = at
    with src.cursor() as cur:
        cur.execute('SELECT "sourceMessageId", "userId", "emojiName", "emojiId", "createdAt" FROM "StarboardReaction"')
        for message_id, user_id, name, emoji_id, at in cur:
            standing.setdefault((message_id, user_id, emoji_of({"name": name, "id": emoji_id})), at)
    return standing, span


def voice(src):
    """Minutes in voice per member, and minutes spent in the same channel per pair of members."""
    events = defaultdict(list)
    span = [None, None]
    with src.cursor() as cur:
        cur.execute("""
            SELECT "eventName", payload, "occurredAt" FROM "GuildEventLogEntry"
            WHERE "eventName" IN ('voice.join', 'voice.leave', 'voice.move') ORDER BY "occurredAt"
        """)
        for name, p, at in cur:
            after, before = p.get("after") or {}, p.get("before") or {}
            user = after.get("userId") or before.get("userId")
            member = (after.get("member") or before.get("member") or {}).get("user") or {}
            if not user or member.get("bot"):
                continue
            events[user].append((name, after.get("channelId"), at))
            span[0] = span[0] or at
            span[1] = at

    sessions = []
    for user, evs in events.items():
        current = None
        for name, channel, at in evs:
            if current and name in ("voice.leave", "voice.move", "voice.join"):
                start, ch = current
                if at - start <= MAX_SESSION:
                    sessions.append((user, ch, start, at))
                current = None
            if name in ("voice.join", "voice.move") and channel:
                current = (at, channel)

    minutes = Counter()
    for user, _, start, end in sessions:
        minutes[user] += (end - start).total_seconds() / 60

    together = Counter()
    by_channel = defaultdict(list)
    for s in sessions:
        by_channel[s[1]].append(s)
    for list_ in by_channel.values():
        list_.sort(key=lambda s: s[2])
        for i, (a, _, a0, a1) in enumerate(list_):
            for b, _, b0, b1 in list_[i + 1:]:
                if b0 >= a1:
                    break
                if a == b:
                    continue
                overlap = (min(a1, b1) - max(a0, b0)).total_seconds() / 60
                if overlap > 0:
                    together[tuple(sorted((a, b)))] += overlap
    return minutes, together, span


def rows(src, sql):
    with src.cursor() as cur:
        cur.execute(sql)
        return cur.fetchall()


def main(src_url, dst_url):
    started = time.time()
    stats = defaultdict(dict)
    sources = {}

    with psycopg.connect(src_url) as src:
        standing, span = reactions(src)
        sources["reactions"] = span
        standing = {k: v for k, v in standing.items() if k[0] not in EXCLUDED_MESSAGES}
        print(f"  reactions: {len(standing)}")

        minutes, together, span = voice(src)
        sources["voice"] = span
        buddies = defaultdict(Counter)
        for (a, b), m in together.items():
            buddies[a][b] += m
            buddies[b][a] += m
        for user, m in minutes.items():
            stats[user]["voice_minutes"] = round(m)
            if buddies[user]:
                buddy, shared = buddies[user].most_common(1)[0]
                stats[user]["voice_buddy"] = {"id": buddy, "minutes": round(shared)}
        print(f"  voice: {len(minutes)} members")

        for author, entries, best_id, best_count in rows(src, """
            SELECT "authorId", count(*), (array_agg("sourceMessageId" ORDER BY "reactionCount" DESC))[1],
                   max("reactionCount")
            FROM "StarboardEntry" GROUP BY 1
        """):
            stats[author]["starboard"] = {"entries": entries, "best_message_id": best_id, "best_count": best_count}
        sources["starboard"] = list(rows(src, 'SELECT min("createdAt"), max("createdAt") FROM "StarboardEntry"')[0])

        for user, voted in rows(src, 'SELECT "userId", count(DISTINCT "pollId") FROM "PollVote" GROUP BY 1'):
            stats[user].setdefault("polls", {})["voted"] = voted
        for user, made in rows(src, 'SELECT "authorId", count(*) FROM "Poll" GROUP BY 1'):
            stats[user].setdefault("polls", {})["created"] = made
        for user, archetype, eligible, voted, bellwether, agreed in rows(src, """
            SELECT "userId", "archetype"::text, "pollsEligible", "pollsVoted", "bellwetherScore", "agreedWithWinner"
            FROM "UserVotingProfile"
        """):
            p = stats[user].setdefault("polls", {})
            p.update({"archetype": archetype, "eligible": eligible, "bellwether": bellwether, "with_winner": agreed})
        twins = defaultdict(list)
        for a, b, affinity, shared in rows(src, """
            SELECT "userIdA", "userIdB", "affinityScore", "sharedPolls" FROM "GuildCoVoteEdge" WHERE "sharedPolls" >= 5
        """):
            twins[a].append((affinity, b, shared))
            twins[b].append((affinity, a, shared))
        for user, list_ in twins.items():
            list_.sort(reverse=True)
            affinity, twin, shared = list_[0]
            stats[user].setdefault("polls", {})["twin"] = {"id": twin, "affinity": affinity, "shared": shared}
            affinity, rival, shared = list_[-1]
            stats[user]["polls"]["rival"] = {"id": rival, "affinity": affinity, "shared": shared}
        sources["polls"] = list(rows(src, 'SELECT min("createdAt"), max("createdAt") FROM "Poll"')[0])

        for user, profit, bankroll in rows(src, 'SELECT "userId", "realizedProfit", bankroll FROM "MarketAccount"'):
            stats[user]["markets"] = {"profit": round(profit, 2), "bankroll": round(bankroll, 2)}
        for user, trades in rows(src, 'SELECT "userId", count(*) FROM "MarketTrade" GROUP BY 1'):
            stats[user].setdefault("markets", {})["trades"] = trades
        for user, made in rows(src, 'SELECT "creatorId", count(*) FROM "Market" GROUP BY 1'):
            stats[user].setdefault("markets", {})["created"] = made
        sources["markets"] = list(rows(src, 'SELECT min("createdAt"), max("createdAt") FROM "MarketTrade"')[0])

        for user, played, wins, net, best, game in rows(src, """
            SELECT "userId", sum("gamesPlayed"), sum(wins), sum("totalNet"), max("bestStreak"),
                   (array_agg(game::text ORDER BY "gamesPlayed" DESC))[1]
            FROM "CasinoUserStat" GROUP BY 1
        """):
            stats[user]["casino"] = {"games": played, "wins": wins, "net": round(net, 2), "best_streak": best,
                                     "favorite": game}
        sources["casino"] = list(rows(src, 'SELECT min("createdAt"), max("createdAt") FROM "CasinoRoundRecord"')[0])

    with psycopg.connect(dst_url) as dst, dst.cursor() as cur:
        cur.execute("TRUNCATE bot_reactions, bot_member_stats, bot_sources")
        with cur.copy("COPY bot_reactions (message_id, user_id, emoji, reacted_at) FROM STDIN") as copy:
            for (message_id, user_id, emoji), at in standing.items():
                copy.write_row((message_id, user_id, emoji[:255], at))
        with cur.copy("COPY bot_member_stats (user_id, data) FROM STDIN") as copy:
            for user, data in stats.items():
                copy.write_row((user, json.dumps(data)))
        for name, (start, end) in sources.items():
            cur.execute("INSERT INTO bot_sources (name, starts_at, ends_at) VALUES (%s, %s, %s)", (name, start, end))
    print(f"  members: {len(stats)}; done in {time.time() - started:.0f}s")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
