"""Loads what GFH Wrapped needs from a gfh-bot database into the awards database.

    uv run --with 'psycopg[binary]' scripts/load_bot.py <gfh-bot database url> <awards database url>

Reads reactions, replies, edits, typing, voice sessions and what Discord showed people listening to
and playing from the bot's event log, plus starboard, polls, markets and casino tables, and replaces
bot_reactions, bot_replies, bot_member_stats, bot_server_stats and bot_sources. The bot only logged
some of the year, so bot_sources records the span each kind of data covers.
"""

import bisect
import json
import sys
import time
from collections import Counter, defaultdict
from datetime import timedelta

import psycopg

MAX_SESSION = timedelta(hours=8)

# Typing counts as one go while the typing events keep coming this close together, and as sent when a
# message follows within the grace period.
TYPING_GAP = timedelta(seconds=20)
TYPING_GRACE = timedelta(seconds=60)

# A status that hasn't changed for this long is taken as stale; a gap this long in the whole log means
# the bot was down, so nothing is counted across it.
MAX_SONG = timedelta(minutes=10)
MAX_ACTIVITY = timedelta(hours=3)
OUTAGE = timedelta(minutes=30)
MIN_PLAY = timedelta(seconds=30)

ACTIVITY_NAMES = {"code": "Visual Studio Code", "roblox": "Roblox", "valorant": "VALORANT",
                  "tom clancy's rainbow six siege": "Rainbow Six Siege"}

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


def messages(src):
    """Replies, edits and deletes from the event log: who replied to which message, and how often
    each member changed or removed what they said."""
    authors = {}
    replies = []
    sent = defaultdict(list)
    span = [None, None]
    with src.cursor(name="messages") as cur:
        cur.itersize = 20000
        cur.execute("""
            SELECT payload->'message', "occurredAt" FROM "GuildEventLogEntry"
            WHERE "eventName" = 'message.create' ORDER BY "occurredAt"
        """)
        for m, at in cur:
            author = m.get("authorId")
            if not author or not m.get("id"):
                continue
            bot = (m.get("author") or {}).get("bot")
            authors[m["id"]] = None if bot else author
            if bot:
                continue
            sent[(author, m.get("channelId"))].append(at)
            target = (m.get("reference") or {}).get("messageId")
            if m.get("type") == 19 and target:
                replies.append((m["id"], author, target, at))
            span[0] = span[0] or at
            span[1] = at

    edited = defaultdict(set)
    with src.cursor(name="edits") as cur:
        cur.itersize = 5000
        cur.execute("""
            SELECT payload->'currentSnapshot'->>'authorId', payload->'currentSnapshot'->>'id'
            FROM "GuildEventLogEntry"
            WHERE "eventName" = 'message.update'
              AND NOT coalesce((payload->'currentSnapshot'->'author'->>'bot')::bool, false)
              AND payload->'currentSnapshot'->>'content' IS DISTINCT FROM payload->'previousSnapshot'->>'content'
        """)
        for author, message_id in cur:
            if author and message_id:
                edited[author].add(message_id)

    deleted = Counter()
    for author, n in rows(src, """
        SELECT payload->'latestSnapshot'->>'authorId', count(*) FROM "GuildEventLogEntry"
        WHERE "eventName" = 'message.delete'
          AND NOT coalesce((payload->'latestSnapshot'->'author'->>'bot')::bool, false)
        GROUP BY 1
    """):
        if author:
            deleted[author] = n
    return authors, replies, sent, {u: len(ids) for u, ids in edited.items()}, deleted, span


def typing(src, sent):
    """How many times each member started typing, and how many of those never became a message."""
    typed = defaultdict(list)
    with src.cursor(name="typing") as cur:
        cur.itersize = 20000
        cur.execute("""
            SELECT payload->'typing'->'user'->>'id', payload->'typing'->>'channelId', "occurredAt"
            FROM "GuildEventLogEntry"
            WHERE "eventName" = 'typing.start' AND NOT coalesce((payload->'typing'->'user'->>'bot')::bool, false)
            ORDER BY "occurredAt"
        """)
        for user, channel, at in cur:
            if user:
                typed[(user, channel)].append(at)

    started, dropped = Counter(), Counter()
    for (user, channel), events in typed.items():
        said = sent.get((user, channel), [])

        def close(first, last):
            started[user] += 1
            i = bisect.bisect_left(said, first)
            if not (i < len(said) and said[i] <= last + TYPING_GRACE):
                dropped[user] += 1

        first = last = events[0]
        for at in events[1:]:
            if at - last > TYPING_GAP:
                close(first, last)
                first = at
            last = at
        close(first, last)
    return started, dropped


def presence(src):
    """What Discord's status showed each member listening to and doing, and for how long. Music counts
    as a play once a song has been up for half a minute."""
    last_event = None
    state = {}
    songs = defaultdict(Counter)
    artists = defaultdict(Counter)
    listened = Counter()
    activities = defaultdict(Counter)
    names = defaultdict(Counter)
    span = [None, None]

    def played(user, song):
        if song and song["time"] >= MIN_PLAY:
            songs[user][(song["title"], song["artist"])] += 1
            artists[user][song["artist"]] += 1

    with src.cursor(name="presence") as cur:
        cur.itersize = 20000
        cur.execute("""
            SELECT payload->'after'->>'userId', payload->'after'->'activities', "occurredAt"
            FROM "GuildEventLogEntry" WHERE "eventName" = 'presence.update' ORDER BY "occurredAt"
        """)
        for user, acts, at in cur:
            if not user:
                continue
            outage = last_event is not None and at - last_event > OUTAGE
            last_event = at
            s = state.setdefault(user, {"at": at, "track": None, "doing": set(), "song": None})
            gap = at - s["at"]
            if not outage:
                if s["track"] and gap <= MAX_SONG:
                    listened[user] += gap.total_seconds()
                    s["song"]["time"] += gap
                    s["song"]["seen"] = at
                if gap <= MAX_ACTIVITY:
                    for key in s["doing"]:
                        activities[user][key] += gap.total_seconds()

            track, doing = None, set()
            for a in acts or []:
                name = (a.get("name") or "").strip()
                if a.get("type") == 2:
                    title, artist = (a.get("details") or "").strip(), (a.get("state") or "").strip()
                    if title and artist and "{{" not in title + artist:
                        track = (title, artist.split(";")[0].strip())
                elif a.get("type") == 0 and name:
                    key = name.casefold()
                    name = ACTIVITY_NAMES.get(key, name)
                    key = name.casefold()
                    names[key][name] += 1
                    doing.add(key)

            song = s["song"]
            if track and song and (song["title"], song["artist"]) == track and at - song["seen"] <= MAX_SONG:
                song["seen"] = at
            elif track:
                played(user, song)
                s["song"] = {"title": track[0], "artist": track[1], "time": timedelta(0), "seen": at}
            s.update({"at": at, "track": track, "doing": doing})
            span[0] = span[0] or at
            span[1] = at
    for user, s in state.items():
        played(user, s["song"])

    display = {key: seen.most_common(1)[0][0] for key, seen in names.items()}
    return songs, artists, listened, activities, display, span


def rows(src, sql):
    with src.cursor() as cur:
        cur.execute(sql)
        return cur.fetchall()


def main(src_url, dst_url):
    started = time.time()
    stats = defaultdict(dict)
    server = {}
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

        for author, entries, best_id, best_count in rows(src, f"""
            SELECT "authorId", count(*), (array_agg("sourceMessageId" ORDER BY "reactionCount" DESC))[1],
                   max("reactionCount")
            FROM "StarboardEntry" WHERE "sourceMessageId" NOT IN ({", ".join(f"'{m}'" for m in sorted(EXCLUDED_MESSAGES))})
            GROUP BY 1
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

        authors, replies, sent, edited, deleted, span = messages(src)
        sources["replies"] = span
        for user, n in edited.items():
            stats[user]["edits"] = n
        for user, n in deleted.items():
            stats[user]["deletes"] = n
        typed, dropped = typing(src, sent)
        for user, n in typed.items():
            stats[user]["typing"] = {"started": n, "dropped": dropped[user]}
        print(f"  replies: {len(replies)}; typing: {len(typed)} members")

        songs, artists, listened, activities, display, span = presence(src)
        sources["status"] = span
        for user, plays in songs.items():
            stats[user]["listening"] = {
                "plays": sum(plays.values()),
                "minutes": round(listened[user] / 60),
                "artist_count": len(artists[user]),
                "artists": [{"name": a, "plays": n} for a, n in artists[user].most_common(5)],
                "songs": [{"name": t, "artist": a, "plays": n} for (t, a), n in plays.most_common(5)],
            }
        for user, seen in activities.items():
            top = [(k, s) for k, s in seen.most_common(6) if s >= 1800]
            if top:
                stats[user]["activities"] = [{"name": display[k], "minutes": round(s / 60)} for k, s in top]
        listeners, plays_by_artist = Counter(), Counter()
        for user, seen in artists.items():
            for artist, n in seen.items():
                listeners[artist] += 1
                plays_by_artist[artist] += n
        song_plays, song_listeners = Counter(), Counter()
        for user, seen in songs.items():
            for song, n in seen.items():
                song_plays[song] += n
                song_listeners[song] += 1
        players, minutes_by_activity = Counter(), Counter()
        for user, seen in activities.items():
            for key, s in seen.items():
                if s >= 1800:
                    players[key] += 1
                    minutes_by_activity[key] += s / 60
        server["soundtrack"] = {
            "listeners": len(songs),
            "plays": sum(song_plays.values()),
            "artists": [{"name": a, "listeners": listeners[a], "plays": plays_by_artist[a]}
                        for a, _ in sorted(listeners.items(), key=lambda x: (-x[1], -plays_by_artist[x[0]]))[:8]],
            "songs": [{"name": t, "artist": a, "listeners": song_listeners[(t, a)], "plays": n}
                      for (t, a), n in sorted(song_plays.items(), key=lambda x: (-song_listeners[x[0]], -x[1]))[:5]],
        }
        server["activities"] = [{"name": display[k], "players": players[k], "minutes": round(minutes_by_activity[k])}
                                for k, _ in sorted(players.items(), key=lambda x: (-x[1], -minutes_by_activity[x[0]]))[:8]]
        print(f"  status: {len(songs)} listening, {len(activities)} doing")

        for user, played, wins, net, best, game in rows(src, """
            SELECT "userId", sum("gamesPlayed"), sum(wins), sum("totalNet"), max("bestStreak"),
                   (array_agg(game::text ORDER BY "gamesPlayed" DESC))[1]
            FROM "CasinoUserStat" GROUP BY 1
        """):
            stats[user]["casino"] = {"games": played, "wins": wins, "net": round(net, 2), "best_streak": best,
                                     "favorite": game}
        sources["casino"] = list(rows(src, 'SELECT min("createdAt"), max("createdAt") FROM "CasinoRoundRecord"')[0])

    with psycopg.connect(dst_url) as dst, dst.cursor() as cur:
        # Replies to messages from before the log started find their author in the archive.
        unknown = list({target for _, _, target, _ in replies if target not in authors})
        cur.execute("SELECT id, author_id FROM archive_messages WHERE id = ANY(%s)", (unknown,))
        authors.update(dict(cur.fetchall()))

        cur.execute("TRUNCATE bot_reactions, bot_replies, bot_member_stats, bot_server_stats, bot_sources")
        with cur.copy("COPY bot_replies (message_id, author_id, target_id, target_author_id, replied_at) FROM STDIN") as copy:
            for message_id, author, target, at in replies:
                if message_id not in EXCLUDED_MESSAGES and target not in EXCLUDED_MESSAGES:
                    copy.write_row((message_id, author, target, authors.get(target), at))
        for name, data in server.items():
            cur.execute("INSERT INTO bot_server_stats (name, data) VALUES (%s, %s)", (name, json.dumps(data)))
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
