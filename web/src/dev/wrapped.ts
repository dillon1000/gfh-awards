/* Fake GFH Wrapped for the dev-only mock API, shaped like the real thing. */
import { readFileSync } from "node:fs"
import { ME, members } from "./data.ts"
import { enrichMessages, messages } from "./messages.ts"

/** A saved `{ wrapped, title }` to serve instead, for looking at the page with real numbers: MOCK_WRAPPED=path. */
const saved = (): { wrapped?: unknown; title?: unknown } | null => {
  const path = process.env["MOCK_WRAPPED"]
  return path ? JSON.parse(readFileSync(path, "utf8")) : null
}

/** The same noise every time, so screenshots don't change between runs. */
const noise = (seed: number) => {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296
  }
}

const daily = (seed: number, scale: number, quietFrom = 400) => {
  const r = noise(seed)
  return Array.from({ length: 365 }, (_, d) => {
    if (d > 351) return 0
    const season = 0.65 + 0.45 * Math.sin((d / 365) * Math.PI * 2 + 0.6)
    const weekend = d % 7 === 3 || d % 7 === 4 ? 1.35 : 1
    const spike = d === 48 ? 5 : 1
    const off = d >= quietFrom && d < quietFrom + 9 ? 0 : 1
    return Math.round(scale * season * weekend * spike * off * (0.35 + r()) * (r() < 0.04 ? 0 : 1))
  })
}

const eras = (channels: ReadonlyArray<{ id: string; name: string; count: number }>, scale: number, words: ReadonlyArray<ReadonlyArray<string>>) => {
  const r = noise(11)
  return {
    channels,
    months: Array.from({ length: 12 }, (_, i) => {
      const lean = i < 4 ? [1, 0.5, 0.3, 0.12, 0.05] : i < 8 ? [0.5, 1.1, 0.4, 0.1, 0.1] : [0.6, 0.4, 0.9, 0.3, 0.08]
      const mix = lean.slice(0, channels.length).map((w) => Math.round(scale * w * (0.7 + r() * 0.6) * (i === 11 ? 0.5 : 1)))
      const other = Math.round(scale * 0.25 * r())
      const home = channels[mix.indexOf(Math.max(...mix))]!
      return { month: i + 1, count: mix.reduce((a, b) => a + b, 0) + other, mix: [...mix, other], home: { id: home.id, name: home.name }, words: words[i]! }
    })
  }
}

export const wrappedMock = () => saved()?.wrapped ?? made()

const made = () => {
  const people = members.filter((x) => x.id !== ME.id && !x.is_bot).slice(0, 26)
  const msgs = enrichMessages(messages.slice(0, 16).map((x) => x.id))
  const grid = Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, (_, h) => Math.round((h >= 20 || h < 2 ? 60 : h > 9 ? 25 : 4) * (1 + ((d * 7 + h) % 5) / 4))))
  const sources = {
    reactions: { from: "2026-03-28T20:38:08Z", to: "2026-10-23T17:44:29Z" },
    voice: { from: "2026-03-28T23:55:36Z", to: "2026-10-23T02:48:31Z" },
    polls: { from: "2026-03-25T05:39:56Z", to: "2026-10-21T11:55:42Z" },
    replies: { from: "2026-03-28T20:37:40Z", to: "2026-10-23T17:58:06Z" },
    status: { from: "2026-03-28T20:35:25Z", to: "2026-10-23T17:58:20Z" }
  }
  const labels = { shameful: 910, cancellable: 644, harassment: 388, racist: 140, violent: 151, homophobic: 120 }
  const myChannels = [{ id: "1", name: "general", count: 7100 }, { id: "2", name: "debate", count: 4300 }, { id: "3", name: "tech", count: 2900 }, { id: "4", name: "sports", count: 980 }, { id: "5", name: "random", count: 682 }]
  const myWords = [["snow", "sled", "cocoa"], ["valentine", "roses", "chocolate"], ["kite", "wind", "march"], ["rain", "boots", "puddle"], ["garden", "tulips", "bees"], ["beach", "sunscreen", "waves"], ["fireworks", "grill", "parade"], ["camping", "tent", "smores"], ["school", "pencils", "bus"], ["pumpkin", "costume", "candy"], ["turkey", "pie", "gravy"], ["tinsel", "cookies", "sleigh"]]
  const serverWords = [["resolutions", "gym", "salad"], ["snowstorm", "shovel", "plow"], ["brackets", "upset", "buzzer"], ["taxes", "refund", "receipts"], ["finals", "graduation", "caps"], ["solstice", "pool", "popsicle"], ["heatwave", "fans", "ice"], ["vacation", "flights", "luggage"], ["leaves", "cider", "sweaters"], ["haunted", "masks", "fog"], ["leftovers", "parade", "naps"], ["gifts", "wrapping", "awards"]]
  const r = noise(5)
  const around = people.slice(0, 16).map((x, i) => ({ id: x.id, match: Math.round((0.6 - i * 0.014) * 1000) / 1000, angle: Math.round((r() * Math.PI * 2 - Math.PI) * 1000) / 1000 }))
  const map = [ME, ...people].map((x, i) => ({ id: x.id, x: Math.round((r() * 2 - 1) * 1000) / 1000, y: Math.round((r() * 2 - 1) * 1000) / 1000, count: 26000 - i * 900 }))
  const web = [ME, ...people.slice(0, 11)]
  const links = web.flatMap((a, i) => web.slice(i + 1).map((b, j) => {
    const ab = Math.round(900 * r() * r() / (1 + (i + j) * 0.35))
    const ba = Math.round(900 * r() * r() / (1 + (i + j) * 0.35))
    return { a: a.id, b: b.id, ab, ba, count: ab + ba }
  })).filter((l) => l.count > 20).sort((a, b) => b.count - a.count)
  return {
    year: 2026,
    years: [2026],
    members: Object.fromEntries([ME, ...people].map((x) => [x.id, x])),
    sources,
    me: {
      year: 2026, messages: 18240, words: 96110, active_days: 301, rank: 3, authors: 48, share: 0.11,
      first: msgs[0], busiest_day: { date: "2026-03-09", count: 288 }, streak: { from: "2026-02-02", to: "2026-07-14", days: 163 },
      heatmap: grid,
      daily: daily(3, 55, 163),
      channels: myChannels,
      eras: eras(myChannels, 1100, myWords),
      people: people.slice(0, 5).map((x, i) => ({ id: x.id, conversations: 1980 - i * 260 })),
      labels: { counts: labels, top: "shameful", rank: { label: "shameful", rank: 4, of: 38 }, worst: msgs[3] },
      vocabulary: { signature: ["zorp", "blimey", "heehee", "yesyes", "gizmo", "oops"].map((w, i) => ({ word: w, count: 60 - i * 9, lift: 12 - i })), emoji: [{ emoji: "😂", count: 131 }, { emoji: "🙃", count: 88 }, { emoji: "😍", count: 24 }], swears: 702 },
      reactions: { received: 2110, given: 1340, received_emoji: [{ emoji: "😂", count: 640 }], given_emoji: [{ emoji: "true", count: 390 }], fans: [{ id: people[1]!.id, count: 455 }], favorites: [{ id: people[2]!.id, count: 170 }], top: { message: msgs[1], count: 38 } },
      replies: {
        sent: 1240, received: 2710, seconds: 74,
        people: people.slice(0, 6).map((x, i) => ({ id: x.id, to: [160, 142, 98, 77, 120, 101][i]!, from: [402, 288, 250, 231, 170, 160][i]! })),
        top: { message: msgs[5], count: 7 }
      },
      sparks: { opened: 612, closed: 701, rank: 3, of: 47, quiet_minutes: 20, best: { message: msgs[6], messages: 520, people: 14, from: "2026-03-09T23:10:00Z", to: "2026-03-10T02:55:00Z" } },
      twin: { id: around[0]!.id, match: around[0]!.match, far: { id: around[15]!.id, match: around[15]!.match }, around, of: 35, own: msgs[7] },
      bot: {
        voice_minutes: 6120, voice_buddy: { id: people[0]!.id, minutes: 3990 },
        starboard: { entries: 96, best_count: 33, best: msgs[2] },
        polls: { voted: 71, created: 22, archetype: "swing", twin: { id: people[3]!.id, affinity: 1, shared: 6 }, rival: { id: people[4]!.id, affinity: -0.43, shared: 7 } },
        markets: { profit: 940.5, trades: 52, created: 11 },
        casino: { games: 29, wins: 9, net: -48200, best_streak: 2, favorite: "blackjack" },
        typing: { started: 6200, dropped: 590 }, edits: 330, deletes: 102,
        listening: {
          plays: 8410, minutes: 23300, artist_count: 760,
          artists: [["The Paper Kites", 402], ["Lumen Drive", 251], ["Static Bloom", 233], ["Velvet Hours", 190], ["Northbound", 172]].map(([name, plays]) => ({ name, plays })),
          songs: [["Glass Harbor", "Lumen Drive", 41], ["Paper Moons", "Static Bloom", 37], ["Slow Signal", "Velvet Hours", 33]].map(([name, artist, plays]) => ({ name, artist, plays }))
        },
        activities: [["Pixel Farm", 40210], ["Orbit Racer", 6120], ["Castle Siege", 2380], ["Block Town", 1710], ["Notepad", 1290]].map(([name, minutes]) => ({ name, minutes }))
      }
    },
    server: {
      year: 2026, messages: 164800, authors: 48,
      posters: [ME, ...people].slice(0, 9).map((x, i) => ({ id: x.id, count: 21400 - i * 2100 })),
      months: [14100, 15020, 17300, 16110, 15400, 13900, 11800, 12100, 10900, 12600, 15800, 9780],
      busiest_day: { date: "2026-03-09", count: 1320 }, heatmap: grid,
      channels: [{ id: "1", name: "debate", count: 52100 }, { id: "2", name: "general", count: 49800 }, { id: "3", name: "tech", count: 12400 }, { id: "4", name: "sports", count: 9120 }, { id: "5", name: "random", count: 6240 }],
      reacted: msgs.slice(4, 7).map((m, i) => ({ message: m, count: 51 - i * 6 })),
      labels: { ...labels, sexist: 900, ableist: 610 },
      most_cancellable: people.slice(0, 3).map((x, i) => ({ id: x.id, count: 644 - i * 120 })),
      emoji: [{ emoji: "😂", count: 4100 }, { emoji: "true", count: 3900 }, { emoji: "❤️", count: 3600 }, { emoji: "🔥", count: 1200 }],
      daily: daily(9, 520),
      eras: eras([{ id: "1", name: "debate", count: 52100 }, { id: "2", name: "general", count: 49800 }, { id: "3", name: "tech", count: 12400 }, { id: "4", name: "sports", count: 9120 }, { id: "5", name: "random", count: 6240 }], 6200, serverWords),
      nights: [[8, 520, 14, "2026-03-09T23:10:00Z", "2026-03-10T02:55:00Z"], [9, 470, 9, "2026-05-02T01:00:00Z", "2026-05-02T03:20:00Z"], [10, 410, 16, "2026-01-20T01:30:00Z", "2026-01-20T04:10:00Z"]]
        .map(([m, count, who, from, to]) => ({ message: msgs[m as number], messages: count, people: who, from, to })),
      conversations: 6240,
      openers: [ME, ...people].slice(0, 5).map((x, i) => ({ id: x.id, count: 612 - i * 90 })),
      closers: [people[0]!, ME, ...people.slice(1)].slice(0, 5).map((x, i) => ({ id: x.id, count: 840 - i * 120 })),
      quiet_minutes: 20,
      voices: { people: map, pair: { a: map[3]!.id, b: map[9]!.id, match: 0.84 } },
      replies: { total: 23900, people: web.map((x, i) => ({ id: x.id, count: 9784 - i * 700 })), links },
      soundtrack: {
        listeners: 18, plays: 19800,
        artists: [["Lumen Drive", 12, 260], ["Static Bloom", 10, 231], ["Velvet Hours", 9, 118], ["Northbound", 8, 52], ["The Paper Kites", 8, 47], ["Cloud Arcade", 7, 160]].map(([name, listeners, plays]) => ({ name, listeners, plays })),
        songs: [["Glass Harbor", "Lumen Drive", 7, 22], ["Paper Moons", "Static Bloom", 6, 40], ["Neon Tide", "Cloud Arcade", 5, 31]].map(([name, artist, listeners, plays]) => ({ name, artist, listeners, plays }))
      },
      activities: [["Block Town", 9, 14020], ["Word Grid", 7, 1980], ["Pixel Farm", 5, 10400], ["Crown Wars", 4, 12210], ["Orbit Racer", 4, 1400], ["Rocket Yard", 3, 6630]].map(([name, players, minutes]) => ({ name, players, minutes }))
    }
  }
}

export const wrappedTitleMock = () => saved()?.title ?? ({
  title: { title: "The 301-day night owl", line: "You started 612 conversations, spent 670 hours in Pixel Farm, and still said yesyes more than anyone." }
})
