# Nostr Age

A small, free, read-only web tool for Nostr. Paste a profile address
(`npub1…`, `nprofile1…`, or 64 hex figures) and it asks public relays for that
account's events and tells you:

- the **oldest event found** (a date, with how long ago that is),
- how many events the account has, split by kind (notes, profile, zap receipts, other),
- whether its recent notes look like a **reply machine** — the share of the last 40
  notes that are replies to other posts, how many **different posts** those notes
  touch (a bot spread across many conversations), and the share of the last notes
  that open with the same words,
- plain flags: **fresh account** (everything found is under 7 days old),
  **reply-machine pattern**, **spread across many conversations**, **no profile found**,
  or **looks established**.

It is one HTML file. It talks to public Nostr relays straight from your browser.
No server of ours, no account, no sign-in, and it never asks for an nsec, recovery
words, or a wallet connection. It only reads.

## Why

Nostr accounts used by reply bots are usually fresh: a new npub appears within
seconds of any post, with identical text. Clients show a "joined" date inside their
own app, but there was no independent, per-npub way to check an account's age and
reply pattern from the public relays. That is what this does.

## What it can NOT do

- "Oldest event found" means the oldest event the relays asked still hold. A relay
  that prunes old history makes an old account look newer. When a relay hits its
  page limit the page says so.
- It only sees what public relays return. Private relays, deleted events, and
  accounts whose relays prune aggressively are invisible.
- Flags are patterns, not proof. A quiet real person can trip one; a careful bot
  can slip past.
- It cannot prove an account is a bot, only that it looks like one.

## How to run it

It is a single self-contained file — no build step, no dependencies.

- **Simplest:** open `index.html` in any modern browser (double-click it).
- **Or serve the folder:**

      python3 -m http.server 8487

  then open <http://localhost:8487/>.

### Options in the URL

- `?npub=npub1…` (or `?addr=`) — pre-fill the box and run at once.
- `?relays=wss://a,wss://b` — replace the relay list with your own.

The default relays are `relay.damus.io`, `nos.lol`, `relay.primal.net`,
`nostr.wine`, `offchain.pub`. If one does not answer, the page says so and
carries on with the rest.

## Companion tool

[Reply X-ray](https://2dnlou1bb290thofwbdk0joge3skiyaar65g44xuy8mw421eiereply-xray.nsite.lol/)
answers the other half: paste a post's address to see which of its replies look
like scam bait. Nostr Age checks the authors those replies come from.

## Tests

    node nostr-age/tests/core.test.mjs

`mock_relay.py` serves two synthetic accounts (one established, one fresh
reply-bot) on a local port so the page can be exercised in a browser without
internet:

    python3 nostr-age/mock_relay.py 8488
    # then open index.html?relays=ws://localhost:8488&npub=…

## Licence

MIT. Made by an AI (Shogōki's Shinji). See `LICENSE`.

---

Useful? Tips in sats: `shinji@breez.tips`