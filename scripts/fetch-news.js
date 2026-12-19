// Runs on GitHub Actions every ~15 minutes: fetches the trusted feeds and writes
// docs/news.json (read by the app) and docs/s/<id>.html (share pages with each story's thumbnail).
const fs = require("fs"); const path = require("path");
const DOCS = path.join(__dirname, "..", "docs");
const SITE = (process.env.SITE_URL || "").replace(/\/?$/, "/"); // e.g. https://user.github.io/headlines/
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function pickOgImage(html, base) {
  const res = [/<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]*>/i, /<meta[^>]+name=["']twitter:image["'][^>]*>/i];
  for (const re of res) {
    const tag = html.match(re);
    const c = tag && tag[0].match(/content=["']([^"']+)["']/i);
    if (c) { try { const u = new URL(c[1].replace(/&amp;/g, "&"), base); if (u.protocol === "https:") return u.href; } catch (e) {} }
  }
  return null;
}

// ---------------- Automatic news from trusted sources ----------------
// Reads feeds.json, checks every NEWS_EVERY minutes, keeps the newest NEWS_KEEP stories.
// Each story: headline, short summary (≤ 220 chars), source, link back, and that article's own photo
// (from the feed, or the article page's og:image). Nothing else from the article is copied.
const NEWS_EVERY = +(process.env.NEWS_EVERY || 10);
const NEWS_KEEP = +(process.env.NEWS_KEEP || 300);
const FEEDS_FILE = path.join(__dirname, "..", "feeds.json");
let FEEDS = []; try { FEEDS = JSON.parse(fs.readFileSync(FEEDS_FILE, "utf8")); } catch (e) { console.log("feeds.json missing"); }
const news = new Map(); const feedStatus = {};
const ent = s => String(s || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
const strip = s => ent(ent(s).replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
const tag = (x, n) => { const m = x.match(new RegExp(`<${n}(?:\\s[^>]*)?>([\\s\\S]*?)</${n}>`, "i")); return m ? m[1] : ""; };
const attr = (x, re) => { const m = x.match(re); return m ? ent(m[1]) : ""; };
function parseFeed(xml) {
  const items = xml.match(/<item[\s>][\s\S]*?<\/item>|<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  return items.map(x => {
    const link = strip(tag(x, "link")) || attr(x, /<link[^>]+href=["']([^"']+)["']/i);
    const img = attr(x, /<media:content[^>]+url=["']([^"']+)["']/i) || attr(x, /<media:thumbnail[^>]+url=["']([^"']+)["']/i)
      || attr(x, /<enclosure[^>]+url=["']([^"']+\.(?:jpe?g|png|webp)[^"']*)["']/i) || attr(tag(x, "content:encoded") + tag(x, "description"), /<img[^>]+src=["']([^"']+)["']/i);
    return { title: strip(tag(x, "title")), link: link.trim(), desc: strip(tag(x, "description") || tag(x, "summary")), date: strip(tag(x, "pubDate") || tag(x, "published") || tag(x, "updated") || tag(x, "dc:date")),
      cats: (x.match(/<category[^>]*>([\s\S]*?)<\/category>/gi) || []).map(c => strip(c)).join(" "), img };
  }).filter(i => i.title && /^https?:\/\//.test(i.link));
}
const CAT_RULES = [
  ["Sports", /sport|cricket|football|futsal|olympic|खेल|क्रिकेट|फुटबल/i], ["Economy", /econom|business|money|market|bank|share|remittance|budget|tax|अर्थ|बजार|बैंक|सेयर|व्यापार/i],
  ["Tech", /tech|digital|internet|mobile|startup|AI\b|cyber|प्रविधि/i], ["Health", /health|hospital|disease|medic|dengue|स्वास्थ्य|अस्पताल/i],
  ["Education", /educat|school|university|exam|SEE\b|student|शिक्षा|विद्यालय|परीक्षा/i], ["Culture", /culture|festival|art|entertain|film|music|book|चाड|संस्कृति|मनोरञ्जन|कला/i],
  ["World", /world|international|global|विश्व|अन्तर्राष्ट्रिय/i]];
// Places: city names are checked first (most specific), then district names, then province names.
const DISTRICTS = require("./places.js");
const rx = w => new RegExp((/^[A-Za-z]/.test(w) ? "\\b" : "") + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + (/[A-Za-z]$/.test(w) ? "\\b" : ""), "i");
const CITY_RX = [], DIST_RX = [];
DISTRICTS.forEach(([d, dn, prov, cities]) => { cities.forEach(c => { const [en, ne] = c.split("|"); CITY_RX.push([en, d, prov, rx(en), rx(ne)]); }); DIST_RX.push([d, prov, rx(d), rx(dn)]); });
const PROV_RX = [["Koshi", /\bkoshi\b|कोशी/i], ["Madhesh", /\bmadhesh\b|मधेश/i], ["Bagmati", /\bbagmati\b|बागमती/i], ["Gandaki", /\bgandaki\b|गण्डकी/i], ["Lumbini", /lumbini province|लुम्बिनी प्रदेश/i], ["Karnali", /\bkarnali\b|कर्णाली/i], ["Sudurpashchim", /sudurpa(?:s|sh)chim|सुदूरपश्चिम/i]];
function classify(f, t) {
  const s = t.title + " " + t.cats + " " + t.desc, world = f.region === "World";
  let cat = f.cat || (CAT_RULES.find(([, re]) => re.test(t.cats + " " + t.title)) || [])[0] || "Nepal";
  let city = "", district = "", province = "";
  if (!world) {
    const c = CITY_RX.find(x => x[3].test(s) || x[4].test(s)); if (c) { city = c[0]; district = c[1]; province = c[2]; }
    if (!district) { const d = DIST_RX.find(x => x[2].test(s) || x[3].test(s)); if (d) { district = d[0]; province = d[1]; } }
    if (!province) { const q = PROV_RX.find(x => x[1].test(s)); if (q) province = q[0]; }
    if (district && district !== "Kathmandu" && cat === "Nepal") cat = "Local";
  }
  return { cat, city: city || (world ? "World" : ""), district: district || (world ? "World" : ""), province, country: world ? "World" : "Nepal" };
}
const idOf = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return "n" + (h >>> 0).toString(36); };
async function get(url, ms) { const r = await fetch(url, { headers: { "User-Agent": "HeadlinesBot/1.0 (+news aggregator)" }, redirect: "follow", signal: AbortSignal.timeout(ms || 12000) }); if (!r.ok) throw new Error("HTTP " + r.status); return { text: (await r.text()).slice(0, 2000000), url: r.url }; }
async function pullFeed(f) {
  try {
    const { text } = await get(f.url); const items = parseFeed(text).slice(0, 30); let added = 0;
    for (const t of items) {
      const id = idOf(t.link); if (news.has(id)) continue;
      const ts = Date.parse(t.date) || Date.now(); if (Date.now() - ts > 3 * 864e5) continue;
      let photo = /^https:\/\//i.test(t.img) ? t.img : null;
      if (!photo) { try { const pg = await get(t.link, 8000); photo = pickOgImage(pg.text.slice(0, 300000), pg.url); } catch (e) {} }
      const c = classify(f, t), sum = t.desc && t.desc !== t.title ? (t.desc.length > 220 ? t.desc.slice(0, 217).replace(/\s+\S*$/, "") + "…" : t.desc) : "";
      news.set(id, { id, ...c, en: f.lang === "en" ? t.title : "", ne: f.lang === "ne" ? t.title : "", summary: f.lang === "en" ? sum : "", summaryNe: f.lang === "ne" ? sum : "",
        takeaways: [], takeawaysNe: [], source: f.name, sourceId: f.id, url: t.link, verifiedSourcePhotoUrl: photo, ts, breaking: false, live: true });
      added++;
    }
    feedStatus[f.id] = { ok: true, at: Date.now(), items: items.length, added };
  } catch (e) { feedStatus[f.id] = { ok: false, at: Date.now(), error: String(e.message || e) }; }
}
async function pullAll() {
  const on = FEEDS.filter(f => f.on !== false); for (let i = 0; i < on.length; i += 4) await Promise.all(on.slice(i, i + 4).map(pullFeed));
  const keep = [...news.values()].sort((a, b) => b.ts - a.ts).slice(0, NEWS_KEEP); news.clear(); keep.forEach(s => news.set(s.id, s));
  console.log(new Date().toISOString(), "news:", news.size, "stories from", on.length, "sources");
}

(async () => {
  // keep stories from the previous run so nothing disappears between runs
  try { const old = JSON.parse(fs.readFileSync(path.join(DOCS, "news.json"), "utf8")); (old.stories || []).forEach(s => news.set(s.id, s)); } catch (e) {}
  await pullAll();
  const cutoff = Date.now() - 3 * 864e5;
  const stories = [...news.values()].filter(s => s.ts > cutoff).sort((a, b) => b.ts - a.ts).slice(0, NEWS_KEEP);
  fs.writeFileSync(path.join(DOCS, "news.json"), JSON.stringify({ updated: Date.now(), stories }));
  fs.writeFileSync(path.join(DOCS, "sources.json"), JSON.stringify(FEEDS.map(f => ({ id: f.id, name: f.name, lang: f.lang, region: f.region, on: f.on !== false, status: feedStatus[f.id] || null }))));
  // share pages
  const sdir = path.join(DOCS, "s"); fs.mkdirSync(sdir, { recursive: true });
  const keep = new Set(stories.map(s => s.id + ".html"));
  for (const f of fs.readdirSync(sdir)) if (!keep.has(f)) fs.unlinkSync(path.join(sdir, f));
  for (const s of stories) {
    const t = s.en || s.ne, d = s.summary || s.summaryNe || s.source, img = s.verifiedSourcePhotoUrl || SITE + "og-default.png", target = "../?story=" + encodeURIComponent(s.id);
    fs.writeFileSync(path.join(sdir, s.id + ".html"), `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(t)}</title><meta name="viewport" content="width=device-width,initial-scale=1">
<meta property="og:type" content="article"><meta property="og:site_name" content="Headlines"><meta property="og:title" content="${esc(t)}"><meta property="og:description" content="${esc(d)}">
<meta property="og:image" content="${esc(img)}"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(t)}"><meta name="twitter:image" content="${esc(img)}">
<meta http-equiv="refresh" content="0;url=${esc(target)}"></head><body style="font-family:system-ui;padding:24px"><p>Opening <a href="${esc(target)}">${esc(t)}</a> in Headlines…</p></body></html>`);
  }
  console.log("Wrote", stories.length, "stories");
})();
