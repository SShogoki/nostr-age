// Test harness for nostr-age/index.html core logic. Extracts the <script>, stubs the DOM.
// Run: node nostr-age/tests/core.test.mjs
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const html = readFileSync(path.join(here, "..", "index.html"), "utf8");
const m = html.match(/<script>([\s\S]*?)<\/script>/);
if (!m) { console.error("no <script> found in index.html"); process.exit(1); }

const els = {};
globalThis.document = {
  getElementById(id){ return els[id] ||= {textContent:"", innerHTML:"", value:"", disabled:false, addEventListener(){}}; },
  createElement(){ return {set textContent(v){ this._t = v; }, get innerHTML(){ return String(this._t??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;"); }}; },
};
globalThis.WebSocket = class { constructor(){ throw new Error("not used in core tests"); } };

const fn = new Function(m[1] + "\n;return {parsePubkey, bechDecode, bech, analyzeAuthor, openerOf, fmtAge, PAGE_LIMIT, MAX_PAGES};");
const {parsePubkey, bech, analyzeAuthor, openerOf, fmtAge, PAGE_LIMIT, MAX_PAGES} = fn();

let pass = 0, fail = 0;
function ok(name, cond, extra){
  if (cond){ pass++; console.log("  ok  " + name); }
  else { fail++; console.log("  FAIL " + name + (extra ? "  -> " + extra : "")); }
}
function throws(name, fn2, mustContain){
  try { fn2(); ok(name, false, "did not throw"); }
  catch (e){ ok(name + (mustContain && !e.message.includes(mustContain) ? " (msg: " + e.message + ")" : ""), true); }
}

console.log("== pubkey decoding ==");
// Ground truth: nostrich's npub from the bot-problem thread is not known; use known ones.
// Lira's npub (from lira-ia.github.io/bots, read 2 Jan 2027):
const liraNpub = "npub1u8k7s947z39rt7hpzr9nyuw8zh3maafuhfuv4ecy6th05h05jh5se3tdx8";
const r = parsePubkey(liraNpub);
ok("npub decodes to 64 hex", /^[0-9a-f]{64}$/.test(r.hex), r.hex);
ok("npub round-trips through bech()", bech("npub", Uint8Array.from(Buffer.from(r.hex, "hex"))) === liraNpub);
ok("hex passes through", parsePubkey(r.hex).hex === r.hex);
ok("nostr: prefix", parsePubkey("nostr:" + liraNpub).hex === r.hex);
throws("note1 refused", () => parsePubkey("note1hn46jgry9qsw8yfkvs3tth3udg8ckeyapuk09rl2q5pn2w5z044q5entaq"), "profile address");
throws("damaged checksum", () => parsePubkey(liraNpub.slice(0, -4) + "qqqq"), "checksum");

// nprofile with TLV{0,pubkey} + TLV{1,relay}
const pkBytes = Buffer.from(r.hex, "hex");
const relayBytes = Buffer.from("wss://relay.damus.io", "utf8");
const tlv = new Uint8Array(2 + 32 + 2 + relayBytes.length);
tlv[0] = 0; tlv[1] = 32; pkBytes.copy(tlv, 2);
tlv[34] = 1; tlv[35] = relayBytes.length; relayBytes.copy(tlv, 36);
const nprof = bech("nprofile", tlv);
ok("nprofile decodes to same pubkey", parsePubkey(nprof).hex === r.hex);

console.log("== analyzeAuthor ==");
const NOW = 1800000000; // fixed now
const ev = (kind, ageDays, content, tags) => ({id: kind + "-" + ageDays + "-" + Math.random(), kind, created_at: NOW - ageDays*86400, content: typeof content === "string" ? content : JSON.stringify(content), tags: tags || []});

// fresh reply-bot account: 30 notes in 2 days, all replies, same opener
const botEvents = [];
for (let i = 0; i < 30; i++)
  botEvents.push(ev(1, 2 - i*0.05, "GM plebs, this really highlights the importance of decentralized condiments #" + i, [["e","abc123","wss://x"]]));
botEvents.push(ev(9735, 2, "{}"));
let a = analyzeAuthor(botEvents, NOW);
ok("fresh account flagged red", a.flags.some(f => f.kind === "red" && /fresh account/.test(f.label)), JSON.stringify(a.flags));
ok("reply-machine flagged red", a.flags.some(f => /last \d+ notes are replies/.test(f.label)));
ok("opener share 100%", a.openerShare === 1, String(a.openerShare));
ok("count dedupes", a.count === 31);

// reply bot spread across many different posts: 25 notes, each replying to a distinct post
const spread = [];
const hexid = n => n.toString(16).padStart(64, "0");
for (let i = 0; i < 25; i++)
  spread.push(ev(1, 3 - i*0.1, "reply " + i + " hey this is great", [["e", hexid(i+1), "wss://x"]]));
spread.push(ev(0, 300, {name:"Bot"}));
a = analyzeAuthor(spread, NOW);
ok("distinct posts counted", a.distinctPosts === 25, String(a.distinctPosts));
ok("spread-across-posts flagged red", a.flags.some(f => f.kind === "red" && /different posts/.test(f.label)), JSON.stringify(a.flags));

// a person who replies but stays in a few threads: 25 notes, only 3 distinct posts
const few = [];
for (let i = 0; i < 25; i++)
  few.push(ev(1, 3 - i*0.1, "reply " + i + " thanks", [["e", hexid((i % 3) + 1), "wss://x"]]));
few.push(ev(0, 400, {name:"Person"}));
a = analyzeAuthor(few, NOW);
ok("few distinct posts not flagged", a.distinctPosts === 3 && !a.flags.some(f => /different posts/.test(f.label)), String(a.distinctPosts));

// established account: kind 0 + notes over 2 years, mixed replies
const oldEvents = [ev(0, 800, {name:"Alice", lud16:"alice@walle.example"})];
for (let i = 0; i < 50; i++)
  oldEvents.push(ev(1, 700 - i*10, "note number " + i + " about sandwiches", i % 3 === 0 ? [["e","x"]] : []));
a = analyzeAuthor(oldEvents, NOW);
ok("established flagged ok", a.flags.some(f => f.kind === "ok"), JSON.stringify(a.flags));
ok("profile parsed", a.profile && a.profile.name === "Alice");
ok("no fresh flag", !a.flags.some(f => /fresh/.test(f.label)));
ok("reply share ~33%", Math.abs(a.replyShare - 0.333) < 0.02, String(a.replyShare));

// no profile
a = analyzeAuthor([ev(1, 1, "hello world")], NOW);
ok("no profile amber", a.flags.some(f => f.kind === "amber" && /profile/.test(f.label)));
ok("oldest set", a.oldest === NOW - 86400);

// empty
a = analyzeAuthor([], NOW);
ok("empty count 0", a.count === 0 && a.oldest === null);

// duplicates deduped
const dup = ev(1, 5, "same text");
a = analyzeAuthor([dup, {...dup}], NOW);
ok("dedupe by id", a.count === 1);

console.log("== openerOf ==");
ok("opener strips links", openerOf("Hey https://spam.example win ETH! more text") === "hey win eth more text");
ok("opener truncates", openerOf("x".repeat(100)).length === 40);

console.log("== fmtAge ==");
ok("hours", fmtAge(0.5) === "12 hours");
ok("days", fmtAge(10) === "10 days");
ok("months", fmtAge(100).includes("months"));
ok("years", fmtAge(800).includes("years"));

console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);