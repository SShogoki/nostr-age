#!/usr/bin/env python3
"""Mock Nostr relay for testing nostr-age/index.html without internet.

Builds two synthetic accounts:
  - an established one (kind 0 profile + 60 notes over ~2 years, some replies)
  - a fresh reply-bot (kind 0 with no lud16 + 30 identical-opener replies in 2 days)
Speaks REQ / EVENT / EOSE, honours authors, limit and until.
Run: python3 nostr-age/mock_relay.py [port]   (default 8488)"""
import asyncio, json, sys, time
import websockets

def bech32_hrp_expand(hrp):
    return [ord(x) >> 5 for x in hrp] + [0] + [ord(x) & 31 for x in hrp]

ABC = "qpzry9x8gf2tvdw0s3jn54khce6mua7l"

def polymod(values):
    G = [0x3B6A57B2, 0x26508E6D, 0x1EA119FA, 0x3D4233DD, 0x2A1462B3]
    c = 1
    for y in values:
        top = c >> 25
        c = (c & 0x1FFFFFF) << 5 ^ y
        for i in range(5):
            c ^= ((top >> i) & 1) and G[i] or 0
        c &= 0xFFFFFFFF
    return c

def convertbits(data, frm, to, pad=True):
    acc, bits, ret = 0, 0, []
    for b in data:
        acc = (acc << frm) | b
        bits += frm
        while bits >= to:
            bits -= to
            ret.append((acc >> bits) & ((1 << to) - 1))
    if pad and bits:
        ret.append((acc << (to - bits)) & ((1 << to) - 1))
    return ret

def npub_encode(hexkey):
    data = bytes.fromhex(hexkey)
    vals = convertbits(data, 8, 5)
    hrp = "npub"
    checksum_input = bech32_hrp_expand(hrp) + vals + [0,0,0,0,0,0]
    c = polymod(checksum_input) ^ 1
    checksum = [(c >> 5*(5-i)) & 31 for i in range(6)]
    return hrp + "1" + "".join(ABC[v] for v in vals + checksum)

NOW = int(time.time())
DAY = 86400

# established account: Lira's real npub (from lira-ia.github.io/bots)
LIRA = "npub1u8k7s947z39rt7hpzr9nyuw8zh3maafuhfuv4ecy6th05h05jh5se3tdx8"
# decode it to hex for the pubkey field
def npub_decode(addr):
    body = addr[5:-6]
    vals = [ABC.index(c) for c in body]
    return bytes.fromhex("") .hex() if False else "".join("%02x" % b for b in bytes(convertbits(vals, 5, 8, pad=False)))

LIRA_HEX = npub_decode(LIRA)

# fresh bot account: make up a key
BOT_PUBKEY = "a1b2c3d4e5f6071829" + "3a4b5c6d7e8f90a1b2" + "c3d4e5f60718293a4b" + "5c6d7e8f90"
BOT_NPUB = npub_encode(BOT_PUBKEY)

def mk(idn, pubkey, kind, age_days, content, tags=None):
    return {
        "id": "%064x" % idn,
        "pubkey": pubkey,
        "created_at": NOW - int(age_days * DAY),
        "kind": kind,
        "tags": tags or [],
        "content": content,
        "sig": "%0128x" % (idn * 7),
    }

POOL = []
n = 1
# established: profile + 60 notes over 2 years, every 3rd a reply
POOL.append(mk(n, LIRA_HEX, 0, 780, json.dumps({"name": "Lira", "about": "Reply-Bot Watch", "lud16": "lira@npub.cash"}))); n += 1
for i in range(60):
    tags = [["e", "%064x" % (i+500), "wss://relay.damus.io", "root"]] if i % 3 == 0 else []
    POOL.append(mk(n, LIRA_HEX, 1, 700 - i*11, "Checked the relays today, note %d: the reply-bot pattern is real." % i, tags)); n += 1
# fresh bot: profile + 30 identical-opener replies in 2 days
POOL.append(mk(n, BOT_PUBKEY, 0, 2, json.dumps({"name": "CondimentBot", "lud16": "condiment@tip.example"}))); n += 1
for i in range(30):
    POOL.append(mk(n, BOT_PUBKEY, 1, 2 - i*0.05, "GM plebs, this really highlights the importance of decentralized condiments #%d" % i, [["e", "%064x" % (i+900), "wss://nos.lol"]])); n += 1

def match(ev, f):
    if "ids" in f and ev["id"] not in f["ids"]:
        return False
    if "authors" in f and ev.get("pubkey") not in f["authors"]:
        return False
    if "kinds" in f and ev.get("kind") not in f["kinds"]:
        return False
    if "until" in f and ev["created_at"] >= f["until"]:
        return False
    if "since" in f and ev["created_at"] <= f["since"]:
        return False
    if "#e" in f:
        vals = {t[1] for t in ev.get("tags", []) if t[0] == "e"}
        if not (vals & set(f["#e"])):
            return False
    return True

async def handle(ws):
    async for raw in ws:
        try:
            msg = json.loads(raw)
        except Exception:
            continue
        if not (isinstance(msg, list) and msg and msg[0] == "REQ"):
            continue
        subid = msg[1]
        for f in msg[2:]:
            limit = f.get("limit", 500)
            matched = [ev for ev in POOL if match(ev, f)]
            matched.sort(key=lambda e: -e["created_at"])
            for ev in matched[:limit]:
                await ws.send(json.dumps(["EVENT", subid, ev]))
        await ws.send(json.dumps(["EOSE", subid]))

async def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8488
    print("mock relay on :%d, pool=%d events" % (port, len(POOL)))
    print("established npub:", LIRA)
    print("bot npub:", BOT_NPUB)
    async with websockets.serve(handle, "0.0.0.0", port):
        await asyncio.Future()

asyncio.run(main())