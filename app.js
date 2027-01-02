/* Mandarin sentence cards. srs.js holds the scheduler; this file holds storage, sound and screens.
   cards.json is the deck in teaching order. A card's id is its number in that list and its key in saved progress,
   so never renumber or reorder existing cards: append new ones or edit text in place.
   grammar.json holds the lessons and their cards. Grammar card n is saved under GBASE + n: append there too, never reorder. */
{
"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const view = $("view"), nav = $("nav"), dlg = $("dlg"), tip = $("tip"), toastEl = $("toast");
const fmt = n => Math.round(n).toLocaleString("en-US");
const plural = (n, w) => fmt(n) + " " + w + (n === 1 ? "" : "s");
const ICON = {
  study: '<path d="M4 5h16v14H4z"/><path d="M12 5v14M4 12h16" stroke-dasharray="2 2.6"/>',
  words: '<path d="M5 6h14M5 12h14M5 18h9"/>', gram: '<path d="M8 4H5v16h3M16 4h3v16h-3M9.5 12h5"/>', stats: '<path d="M5 19V11M12 19V5M19 19v-9"/>',
  set: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  say: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/>',
  slow: '<circle cx="12" cy="13" r="7.5"/><path d="M12 9v4l2.6 1.8M9.5 2.8h5"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>', undo: '<path d="M8.5 5L4 9.5 8.5 14"/><path d="M4 9.5h10a5.5 5.5 0 0 1 0 11h-3"/>',
  more: '<circle cx="5.5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="18.5" cy="12" r="1.2"/>'
};
const icon = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;

/* ---------- deck ---------- */
const GBASE = 5000;
let DECK = [], GR = { lessons: [], cards: [] }, BYW = new Map(), COVER = { sp: [0], wr: [0] };
const rec = i => i >= GBASE ? GR.cards[i - GBASE] : DECK[i];
const isG = i => i >= GBASE;
const words = () => cards.slice(0, DECK.length); // the word deck without grammar cards
const bare = t => BYW.has(t) ? t : (t.length === 2 && t[0] === t[1] && BYW.has(t[0]) ? t[0] : null);

/* ---------- saved state ---------- */
const DEF = { perDay: 7, revMax: 200, front: "both", again: true, rate: 1, zh: "kai", extra: 0, extraDay: 0, gram: 1, t: 0 };
let cards = [], prefs = { ...DEF }, days = {};      // days: {dayNumber: {device: counters}}
const K = ["s", "d", "v", "e", "r", "l", "p", "f", "t"];
const pack = c => K.map(k => c[k] || 0);
const unpack = a => { const c = {}; K.forEach((k, i) => c[k] = a[i] || 0); return c; };
const rand = () => Math.random().toString(36).slice(2, 10);
const ls = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage may be off */ } } };
let dev = ls.get("msc:dev"); if (!dev) { dev = "d" + rand(); ls.set("msc:dev", dev); }

const WEB = typeof GH !== "undefined" && !window.claude; // the copy hosted on GitHub Pages
const store = {
  mode: "wait",            // wait, sync, local
  late: false, uid: null, col: {}, known: new Set(), seen: {}, dirtyC: new Set(), dirtyD: new Set(), dirtyP: false, busy: false, failed: false,
  chunk: i => Math.floor(i / 50),
  mirror() {
    clearTimeout(this.mt);
    this.mt = setTimeout(() => this.mirrorNow(), 250);
  },
  mirrorNow() {
    const c = {}; cards.forEach((x, i) => { if (x) c[i] = pack(x); });
    ls.set("msc:data", { uid: this.uid || (this.cached && this.cached.uid) || null, c, days, prefs, dc: [...this.dirtyC], dd: [...this.dirtyD], dp: this.dirtyP });
  },
  // A copy on this device lets the page open at once; the saved copy in Claude always gets merged in, newest change wins per card.
  loadMirror() {
    const m = ls.get("msc:data"); if (!m) return false;
    this.cached = m;
    for (const i in m.c) if (i < cards.length) cards[i] = unpack(m.c[i]);
    days = m.days || {}; prefs = { ...DEF, ...m.prefs };
    this.dirtyC = new Set(m.dc); this.dirtyD = new Set(m.dd); this.dirtyP = !!m.dp;
    return Object.keys(m.c).length > 0;
  },
  card(i) { this.dirtyC.add(i); this.mirror(); this.soon(); },
  day(d) { this.dirtyD.add(d); this.mirror(); this.soon(); },
  pref() { prefs.t = Date.now(); this.dirtyP = true; this.mirror(); this.soon(); },
  soon() {
    clearTimeout(this.ft); this.badge(); if (this.mode === "local") return;
    // GitHub limits writes per hour, so answers go up in batches. They are already safe on this device.
    this.ft = setTimeout(() => this.flush(), this.gh ? Math.max(4000, (this.wrote || 0) + 25000 - Date.now()) : 1200);
  },
  pending() { return this.dirtyC.size + this.dirtyD.size + (this.dirtyP ? 1 : 0); },
  async put(col, id, body) {
    const ref = this.col[col].doc(id), key = col + "/" + id;
    if (this.known.has(key)) await ref.update(body); else { await ref.set(body); this.known.add(key); }
  },
  async flush() {
    if (this.gh) return this.sync();
    if (this.mode !== "sync" || this.busy || !this.pending()) return;
    this.busy = true; clearTimeout(this.ft);
    try {
      const by = {}; for (const i of this.dirtyC) (by[this.chunk(i)] ||= []).push(i);
      const jobs = Object.entries(by).map(([n, ids]) => async () => {
        const c = {}, sent = ids.map(i => [i, cards[i].t]);
        for (const i of ids) c[i] = pack(cards[i]);
        await this.put("cards", "c" + n, { c });
        for (const [i, t] of sent) if (cards[i].t === t) this.dirtyC.delete(i);
      });
      for (const d of [...this.dirtyD]) jobs.push(async () => {
        const own = days[d] && days[d][dev]; if (!own) { this.dirtyD.delete(d); return; }
        const u = own.u; await this.put("days", SRS.dayKey(+d), { k: +d, d: { [dev]: { ...own } } });
        if (own.u === u) this.dirtyD.delete(d);
      });
      if (this.dirtyP) jobs.push(async () => { const t = prefs.t; await this.put("prefs", "main", { ...prefs }); if (prefs.t === t) this.dirtyP = false; });
      while (jobs.length) await Promise.all(jobs.splice(0, 4).map(j => j()));
      this.failed = false; this.wait = 0;
    } catch (e) {
      this.failed = e && e.code === "quota_exceeded" ? "full" : e && (e.code === "revoked" || e.code === "not_granted") ? "lost" : "retry";
      this.wait = Math.min(60000, (this.wait || 2000) * 2);
      if (this.failed === "retry") setTimeout(() => this.flush(), this.wait * (0.8 + Math.random() * 0.4));
    }
    this.busy = false; this.mirror(); this.badge();
    if (!this.failed && this.pending()) this.soon();
  },
  /* GitHub storage: the whole progress file is read, merged and written back. Anything newer here than in the file is
     sent again, so if two devices write at the same moment nothing is lost: the next sync puts it back. */
  snapshot() {
    const c = { ...this.later }; cards.forEach((x, i) => { if (x) c[i] = pack(x); });
    return { app: "mandarin-sentence-cards", v: 1, saved: new Date().toISOString(), c, days, prefs };
  },
  absorb(j) {
    let changed = false;
    for (const i in j.c || {}) {
      if (!Array.isArray(j.c[i]) || !/^\d+$/.test(i)) continue;
      if (+i >= cards.length) { (this.later ||= {})[i] = j.c[i]; continue; } // cards from a newer version of the deck
      const r = unpack(j.c[i]), c = cards[i];
      if (!c || r.t > c.t) { cards[i] = r; this.dirtyC.delete(+i); changed = true; }
    }
    for (const n in j.days || {}) for (const v in j.days[n]) {
      const mine = days[n] && days[n][v], r = j.days[n][v];
      if (!mine || (r.u || 0) > (mine.u || 0)) { (days[n] ||= {})[v] = { ...r }; changed = true; }
    }
    if (j.prefs && (j.prefs.t || 0) > (prefs.t || 0)) { prefs = { ...DEF, ...j.prefs }; this.dirtyP = false; changed = true; }
    return changed;
  },
  ahead(j) { // mark whatever this device has that the file doesn't
    cards.forEach((c, i) => { if (c && !(j.c && j.c[i] && j.c[i][8] >= c.t)) this.dirtyC.add(i); });
    for (const n in days) for (const v in days[n]) { const r = j.days && j.days[n] && j.days[n][v]; if (!r || (r.u || 0) < (days[n][v].u || 0)) this.dirtyD.add(+n); }
    if ((prefs.t || 0) > ((j.prefs && j.prefs.t) || 0)) this.dirtyP = true;
  },
  async sync() {
    if (this.busy) { this.again = true; return; }
    if (!GH.creds) return;
    this.busy = true; clearTimeout(this.ft); const was = this.mode; let changed = false;
    try {
      let j; const read = () => GH.read();
      try { j = await read(); }
      catch (e) {
        if (e.code !== 401 && e.code !== 404) throw e;
        if (await GH.refresh()) j = await read();
        else if (e.code === 404) { await GH.recreate(this.snapshot()); j = await read(); }
        else throw e;
      }
      if (!GH.creds) { this.busy = false; return; } // signed out meanwhile
      j ||= { c: {} };
      changed = this.absorb(j); this.ahead(j); this.mode = "sync"; this.late = false;
      if (this.pending()) {
        const ids = [...this.dirtyC].map(i => [i, cards[i].t]), ds = [...this.dirtyD].map(d => [d, JSON.stringify(days[d])]), pt = prefs.t;
        await GH.write(this.snapshot()); this.wrote = Date.now();
        for (const [i, t] of ids) if (cards[i].t === t) this.dirtyC.delete(i);
        for (const [d, t] of ds) if (JSON.stringify(days[d]) === t) this.dirtyD.delete(d);
        if (prefs.t === pt) this.dirtyP = false;
      }
      this.failed = false; this.wait = 0; this.ok = Date.now();
    } catch (e) {
      this.failed = e.code === 401 || e.code === 403 ? "key" : e.code === "damaged" ? "damaged" : e.code === "limit" ? "limit" : "offline";
      if (this.mode === "wait") this.late = true;
      this.wait = this.failed === "limit" ? 300000 : Math.min(60000, (this.wait || 2000) * 2);
      if (this.failed === "offline" || this.failed === "limit") { clearTimeout(this.rt); this.rt = setTimeout(() => this.flush(), this.wait * (0.8 + Math.random() * 0.4)); }
    }
    this.busy = false; this.mirror();
    if (was !== this.mode || this.late) render(); else if (changed) remoteChange(); else this.badge();
    if (this.again) { this.again = false; this.soon(); } else if (!this.failed && this.pending()) this.soon();
  },
  connectGH() {
    const c = GH.load(); this.gh = !!c;
    if (!c) { this.mode = "local"; render(); return; }
    this.claim(c.user.toLowerCase()); this.mode = this.cached ? "sync" : "wait"; render(); this.sync();
  },
  claim(uid) { // a different person's copy on a shared computer is dropped, never merged
    if (this.cached && this.cached.uid && this.cached.uid !== uid) { cards.fill(null); days = {}; prefs = { ...DEF }; this.dirtyC.clear(); this.dirtyD.clear(); this.dirtyP = false; this.cached = null; }
    this.uid = uid;
  },
  signOut() {
    GH.forget(); this.gh = false; this.uid = this.cached = null; this.later = null; this.mode = "local"; this.failed = false; clearTimeout(this.ft); clearTimeout(this.rt);
    cards.fill(null); days = {}; prefs = { ...DEF }; this.dirtyC.clear(); this.dirtyD.clear(); this.dirtyP = false; session.undo = []; clearTimeout(this.mt); localStorage.removeItem("msc:data");
  },
  status() {
    if (WEB && this.mode === "local") return "Progress is on this device only. Sign in to keep it safe and use it everywhere.";
    if (this.gh && this.mode === "sync") {
      if (this.failed === "key") return "GitHub stopped accepting your key, so new progress is only on this device. Make a new key in Settings.";
      if (this.failed === "damaged") return "The saved file on GitHub can't be read, so nothing was changed there. New progress is on this device.";
      if (this.failed) return this.pending() ? "No connection to GitHub. Progress is on this device and will be sent when it's back." : "No connection to GitHub. Everything so far is saved.";
      return !this.ok ? "Checking GitHub…" : this.pending() ? "Saving to GitHub…" : "Saved to your GitHub account.";
    }
    if (this.gh && this.failed === "key") return "GitHub didn't accept your key. Make a new one in Settings.";
    if (this.gh && this.failed === "damaged") return "The saved file on GitHub can't be read. Nothing was changed there.";
    if (this.mode === "local") return "Progress is being kept on this device only.";
    if (this.mode === "wait") return this.late ? "Can't reach your saved progress yet. Still trying." : "Checking for progress from your other devices…";
    if (this.failed === "full") return "Saved storage is full, so new progress stays on this device.";
    if (this.failed === "lost") return "The connection to your saved progress closed. Reload the page to save.";
    if (this.failed) return "Not saved yet. Trying again.";
    return this.pending() ? "Saving…" : "Saved to your Claude account.";
  },
  badge() { const e = $("sync"); if (e) e.textContent = this.status(); },
  merge(kind, snap) {
    let changed = false;
    for (const doc of snap.docs) {
      const b = doc.data(); if (!b) continue;
      if (!snap.metadata.fromCache) this.known.add(kind + "/" + doc.id);
      if (kind === "cards") for (const i in b.c || {}) {
        const r = unpack(b.c[i]), c = cards[i];
        if (i < cards.length && (!c || r.t > c.t)) { cards[i] = r; this.dirtyC.delete(+i); changed = true; }
      }
      else if (kind === "days") { const n = SRS.keyDay(doc.id); if (!Number.isFinite(n)) continue;
        for (const v in b.d || {}) { const mine = days[n] && days[n][v]; if (!mine || (b.d[v].u || 0) > (mine.u || 0)) { (days[n] ||= {})[v] = { ...b.d[v] }; changed = true; } } }
      else if (doc.id === "main" && (b.t || 0) > (prefs.t || 0)) { prefs = { ...DEF, ...b }; changed = true; }
    }
    return changed;
  },
  async connect() {
    if (WEB) return this.connectGH();
    const late = setTimeout(() => { if (this.mode === "wait") { this.late = true; render(); } }, 10000);
    const use = n => window.claude && window.claude.use ? window.claude.use(n).catch(() => null) : Promise.resolve(null);
    const [db, user] = await Promise.all([use("db"), use("user")]);
    const uid = db && user ? await user.id().catch(() => null) : null;
    if (!db || !uid) { clearTimeout(late); this.mode = "local"; render(); return; }
    // A different person's copy on a shared computer is dropped, never merged.
    if (this.cached && this.cached.uid && this.cached.uid !== uid) { cards.fill(null); days = {}; prefs = { ...DEF }; this.dirtyC.clear(); this.dirtyD.clear(); this.dirtyP = false; }
    this.uid = uid;
    for (const k of ["cards", "days", "prefs"]) {
      this.col[k] = db.collection("data/users/" + uid + "/lists/" + k);
      const q = k === "days" ? this.col[k].orderBy("k", "desc").limit(1000) : this.col[k].limit(1000); // newest 1,000 study days
      q.onSnapshot(snap => {
        const changed = this.merge(k, snap);
        if (!snap.metadata.fromCache) this.seen[k] = true;
        if (this.mode !== "sync" && this.seen.cards && this.seen.days && this.seen.prefs) {
          clearTimeout(late); this.mode = "sync"; this.late = false; this.mirror(); this.flush(); render(); return;
        }
        if (changed) { this.mirror(); remoteChange(); }
      }, () => { clearTimeout(late); this.failed = "lost"; if (this.mode === "wait") this.late = true; render(); });
    }
  }
};
// True while we don't know whether progress exists elsewhere and this device has no copy: studying now could start you over.
const mustWait = () => store.mode === "wait" && !store.cached;

/* ---------- counters ---------- */
const today = () => SRS.dayOf(Date.now());
function tally(d) { const o = {}; for (const v in days[d] || {}) for (const k in days[d][v]) if (k !== "u") o[k] = (o[k] || 0) + days[d][v][k]; return o; }
function bump(d, delta, sign = 1) {
  const o = (days[d] ||= {})[dev] ||= {};
  for (const k in delta) o[k] = (o[k] || 0) + sign * delta[k];
  o.u = Date.now(); store.day(d);
}
const learned = c => !!c && (c.s === SRS.REVIEW || c.s === SRS.RELEARN || c.s === SRS.KNOWN);
const solid = c => !!c && (c.s === SRS.KNOWN || (c.s === SRS.REVIEW && c.v >= SRS.CFG.matureDays));
const extraNow = () => prefs.extraDay === today() ? prefs.extra : 0;
function opts() {
  const t = tally(today());
  return { now: Date.now(), newLeft: Math.max(0, prefs.perDay + extraNow() - (t.n || 0)), words: DECK.length, first: gramNew(), revLeft: Math.max(0, prefs.revMax - (t.rp || 0) - (t.rf || 0)), skip: session.skipDay === today() ? session.skip : {}, last: session.last, sinceNew: session.sinceNew };
}
function setCard(i, c, day, delta) { cards[i] = c; store.card(i); if (delta) bump(day, delta); }
// Change a card outside of grading, keeping the history line honest about words gained or lost.
function mark(i, s) {
  const old = cards[i], c = { ...(old || SRS.blank()), s, t: Date.now() };
  if (s === SRS.NEW) Object.assign(c, SRS.blank(), { t: Date.now() });
  const k = isG(i) ? 0 : 1, g = k * (learned(c) - learned(old)), m = k * (solid(c) - solid(old)), dl = {};
  if (g) dl.lw = g; if (m) dl.mt = m;
  session.undo.push({ i, prev: old, day: today(), delta: dl });
  setCard(i, c, today(), g || m ? dl : null);
}

/* ---------- grammar lessons ----------
   A lesson opens once every word before its "at" position has been learned, so its sentences hold nothing new except the
   pattern. Starting one gives its cards a first-seen day; until then they stay out of the queue. */
const own = L => L.x.filter(n => GR.cards[n].c).map(n => GBASE + n);
const begun = L => own(L).some(i => cards[i] && (cards[i].f || cards[i].s));
function gramNew() { const o = []; for (const L of GR.lessons) for (const i of own(L)) { const c = cards[i]; if (c && c.s === SRS.NEW && c.f) o.push(i); } return o; }
function gramToday() { const d = today(); return GR.lessons.filter(L => { const f = own(L).map(i => cards[i] ? cards[i].f : 0).filter(Boolean); return f.length && Math.min(...f) === d; }).length; }
function reach() { const k = cards.findIndex((c, i) => i < DECK.length && !(c && c.s !== SRS.NEW && c.s !== SRS.LEARN)); return k < 0 ? DECK.length : k; } // words learned without a gap
function lessonDue() {
  if (!prefs.gram || !prefs.perDay || gramToday() >= prefs.gram) return null;
  const n = reach(); return GR.lessons.find(L => L.at <= n && !begun(L)) || null;
}
function startLesson(L, s = SRS.NEW) { const t = Date.now(), d = today(); for (const i of own(L)) { cards[i] = { ...SRS.blank(), s, f: s ? 0 : d, t }; store.card(i); } }

/* ---------- sound ----------
   iPhones only let a page speak after a tap, and only through a player that the tap started.
   One <audio> element is started by the Study button and reused for every clip. Each audio file holds ten cards. */
const sound = {
  el: new Audio(), files: new Map(), urls: new Map(), tok: 0, ready: false,
  unlock() {
    if (this.ready) return; this.ready = true;
    this.el.preload = "auto";
    const n = 800, b = new Uint8Array(44 + n), v = new DataView(b.buffer), w = (o, s) => [...s].forEach((c, k) => b[o + k] = c.charCodeAt(0));
    w(0, "RIFF"); v.setUint32(4, 36 + n, true); w(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, "data"); v.setUint32(40, n, true); b.fill(128, 44);
    this.el.src = "data:audio/wav;base64," + btoa(String.fromCharCode(...b));
    const p = this.el.play(); if (p) p.catch(e => { if (e.name === "NotAllowedError") this.ready = false; });
  },
  name: i => isG(i) ? "h" + String(Math.floor((i - GBASE) / 10)).padStart(2, "0") : String(Math.floor(i / 10)).padStart(3, "0") + "c", // a new recording needs a new name: devices keep files by name
  file(i) {
    const n = this.name(i);
    if (!this.files.has(n)) {
      const p = fetch("audio/" + n + ".mp3").then(r => { if (!r.ok) throw new Error("audio " + r.status); return r.arrayBuffer(); });
      p.catch(() => this.files.delete(n)); this.files.set(n, p);
      if (this.files.size > 40) this.files.delete(this.files.keys().next().value);
    }
    return this.files.get(n);
  },
  async url(i, kind) {
    const k = kind + i; if (this.urls.has(k)) return this.urls.get(k);
    const a = rec(i).a, [o, n] = kind === "s" ? [a[0], a[1]] : [a[2], a[3]];
    const part = (await this.file(i)).slice(o, o + n);
    let u; if (this.asData) { let t = ""; for (const x of new Uint8Array(part)) t += String.fromCharCode(x); u = "data:audio/mpeg;base64," + btoa(t); }
    else u = URL.createObjectURL(new Blob([part], { type: "audio/mpeg" }));
    this.urls.set(k, u);
    if (this.urls.size > 60) { const [k0, u0] = this.urls.entries().next().value; if (u0 !== this.el.src) URL.revokeObjectURL(u0); this.urls.delete(k0); }
    return u;
  },
  prefetch(list) { for (const i of list) for (const k of isG(i) ? ["s"] : ["s", "w"]) this.url(i, k).catch(() => {}); },
  stop() { this.tok++; this.el.pause(); },
  // list: [[card, "s" sentence or "w" word], ...] played one after the other
  async play(list, rate = prefs.rate) {
    const t = ++this.tok; this.el.pause();
    try {
      for (const [i, kind] of list) {
        const k = kind + i, u = this.urls.get(k) || await this.url(i, kind);
        if (t !== this.tok) return;
        const el = this.el; el.src = u; el.defaultPlaybackRate = el.playbackRate = rate; el.preservesPitch = el.webkitPreservesPitch = true;
        const end = new Promise(r => { el.onended = r; el.onpause = () => { if (t !== this.tok) r(); }; el.onerror = r; });
        await el.play(); if (t !== this.tok) return;
        this.say(""); await end; if (t !== this.tok) return;
      }
    } catch (e) {
      if (t !== this.tok || (e && e.name === "AbortError")) return;
      if (e && e.name === "NotSupportedError" && !this.asData) { this.asData = true; this.urls.clear(); return this.play(list, rate); } // some browsers refuse blob audio in a frame
      this.say(e && e.name === "NotAllowedError" ? "tap" : "fail");
    }
  },
  say(s) {
    const b = $("play"); if (b) b.classList.toggle("pulse", s === "tap");
    const m = $("amsg"); if (m) m.textContent = s === "tap" ? "Your browser blocked the sound. Tap Play once." : s === "fail" ? "The sound didn't load. Tap Play to try again." : "";
  }
};

/* ---------- study session ---------- */
const session = { on: false, i: -1, back: false, t0: 0, last: -1, sinceNew: 0, undo: [], skip: {}, skipDay: 0, sel: null, count: 0, lesson: null };
function start() { sound.unlock(); session.on = true; session.last = -1; session.opened = false; advance(); }
function stopStudy() { session.on = false; session.lesson = null; session.i = -1; sound.stop(); tab = "study"; render(); store.flush(); }
function advance() {
  const o = opts(), r = SRS.next(cards, o), L = lessonDue(), now = Date.now();
  // A lesson comes first when a session starts, or after today's cards when those cards are what unlocked it.
  if (L && (!session.opened || r.i < 0 || (!r.q.rev.length && !r.q.fresh.length && !(cards[r.i].d <= now)))) { session.opened = true; session.lesson = L; session.i = -1; session.q = r.q; sound.stop(); render(); view.scrollTop = 0; sound.prefetch(L.x.map(n => GBASE + n)); return; }
  session.opened = true; session.lesson = null;
  session.i = r.i; session.back = false; session.sel = null; session.t0 = Date.now(); session.q = r.q;
  if (r.i < 0) { session.on = false; sound.stop(); session.finished = true; render(); store.flush(); return; }
  render(); view.scrollTop = 0;
  if (prefs.front !== "read") sound.play([[r.i, "s"]]); else sound.stop();
  const q = r.q; sound.prefetch([...new Set([r.i, ...q.learn.slice(0, 3), ...q.rev.slice(0, 4), ...q.fresh.slice(0, 2)])]);
}
function reveal() {
  if (session.back) return; session.back = true; render();
  const i = session.i;
  if (prefs.front !== "both") sound.play([[i, "s"]]); else if (prefs.again) sound.play(isG(i) ? [[i, "s"]] : [[i, "w"], [i, "s"]]);
}
function grade(g) {
  if (!session.on || !session.back) return;
  const i = session.i, now = Date.now(), d = SRS.dayOf(now), old = cards[i], was = old ? old.s : SRS.NEW, c = SRS.answer(old, g, now, i);
  const dl = { r: 1, ["abcd"[g]]: 1, ms: Math.min(60000, now - session.t0) };
  if (was === SRS.NEW) { dl[isG(i) ? "gn" : "n"] = 1; session.sinceNew = 0; }
  if (was === SRS.REVIEW) { dl[g ? "rp" : "rf"] = 1; session.sinceNew++; }
  const k = isG(i) ? 0 : 1, w = k * (learned(c) - learned(old)), m = k * (solid(c) - solid(old)); if (w) dl.lw = w; if (m) dl.mt = m;
  session.undo.push({ i, prev: old, day: d, delta: dl, graded: true, sinceNew: session.sinceNew }); if (session.undo.length > 100) session.undo.shift();
  setCard(i, c, d, dl); session.last = i; session.count++;
  const leech = c.l > old?.l && c.l >= SRS.CFG.leech && c.l % 4 === 0;
  advance();
  if (leech) toast(`You've missed ${isG(i) ? "this one" : DECK[i].w} ${c.l} times. Bin it and move on?`, "Bin it", () => { mark(i, SRS.BINNED); if (session.on && session.i === i) advance(); });
}
function undo() {
  const u = session.undo.pop(); if (!u) return;
  const t = Date.now(); cards[u.i] = { ...(u.prev || SRS.blank()), t }; store.card(u.i);
  if (Object.keys(u.delta).length) bump(u.day, u.delta, -1);
  if (u.graded) { session.on = true; session.lesson = null; session.i = u.i; session.last = -1; session.back = true; session.sel = null; session.t0 = t; session.q = SRS.queues(cards, opts()); session.count--; tab = "study"; render(); }
  else { toast("Undone"); session.on ? advance() : render(); }
}
function bury() { const i = session.i; if (session.skipDay !== today()) { session.skip = {}; session.skipDay = today(); } session.skip[i] = true; advance(); }
function remoteChange() { if (!session.on) render(); } // never swap a card out from under the learner

/* ---------- shared pieces ---------- */
const grid = (w, cls = "") => `<span class="grid n${Math.min(4, w.length)} ${cls}" lang="zh-Hans">${[...w].map(c => `<span>${c}</span>`).join("")}</span>`;
function sentence(i, back) {
  const r = rec(i), hot = isG(i) ? GR.lessons[r.l].m : null;
  const n = r.t.length, len = r.t.reduce((a, t) => a + t[0].length, 0);
  const fs = `clamp(30px,min(${(86 / Math.max(5, len)).toFixed(1)}vw,9vh),${len <= 4 ? 84 : len <= 7 ? 68 : 56}px)`;
  let out = "";
  for (let k = 0; k < n; k++) {
    let [t, p] = r.t[k]; if (!p) continue;
    let tail = r.t[k + 1] && !r.t[k + 1][1] ? r.t[k + 1][0] : "";
    const cls = "tok" + (back && (hot ? hot.includes(t) : bare(t) === r.w) ? " t" : "") + (back && t === session.sel ? " sel" : "");
    const inner = `<span class="py"${back ? ' lang="zh-Latn"' : ' aria-hidden="true"'}>${p}</span><span class="hz" lang="zh-Hans">${t}</span>`;
    const w = back ? `<button class="${cls}" data-tok="${t}">${inner}</button>` : `<span class="${cls}">${inner}</span>`;
    out += tail ? `<span class="grp">${w}<span class="pt" lang="zh-Hans">${tail}</span></span>` : w;
  }
  return `<div class="sent ${back ? "back" : "front"}" style="--fs:${fs}">${out}</div>`;
}
function wordPanel(i) {
  const r = rec(i), lead = isG(i) && !session.sel, L = isG(i) && GR.lessons[r.l];
  if (lead) return `<div class="word gnote"><div><b>${zh(L.t)}</b><span>${zh(pat(L, r.t))}</span></div><button class="btn soft" data-a="peek" data-l="${r.l}">See the lesson</button></div>`;
  const t = session.sel ?? r.w, b = bare(t), j = b ? BYW.get(b) : i, e = DECK[j], other = b !== r.w;
  const py = (r.t.find(x => x[0] === t) || [0, e.p])[1];
  const g = t !== b ? e.g + " (said twice: softer, briefer)" : e.g;
  return `<div class="word ${other ? "other" : ""}">${grid(t)}<div><b>${esc(other ? py : e.p)}</b><span>${esc(g)}</span></div><button class="ico" data-a="word" data-i="${j}" aria-label="Play the word">${icon("say")}</button></div>`;
}
// The pattern a lesson card shows: the one sharing most marker characters with its sentence.
function pat(L, toks) {
  const s = toks.map(t => t[0]).join(""), fit = f => { const z = f[0].match(/[\u4e00-\u9fff]/g) || []; return z.filter(c => s.includes(c)).length - z.filter(c => !s.includes(c)).length; };
  return L.f.reduce((a, b) => fit(b) > fit(a) ? b : a)[0];
}
/* Chinese inside an explanation: each word can be tapped for its sound and meaning. */
function cut(s) {
  const o = []; for (let i = 0; i < s.length;) { let n = Math.min(4, s.length - i); while (n > 1 && !BYW.has(s.slice(i, i + n))) n--; o.push(s.slice(i, i + n)); i += n; } return o;
}
const zh = s => esc(s).replace(/[\u4e00-\u9fff]+/g, m => `<span lang="zh-Hans" class="zi">${cut(m).map(w => { const b = bare(w); return b ? `<button data-w="${BYW.get(b)}">${w}</button>` : w; }).join("")}</span>`);
const spoken = (toks, hot) => toks.map(([t, p], k) => { if (!p) return ""; const b = bare(t), e = toks[k + 1] && !toks[k + 1][1] ? toks[k + 1][0] : "", h = `<span class="py" lang="zh-Latn">${p}</span><span class="hz" lang="zh-Hans">${t}</span>`, c = "tok" + (hot.includes(t) ? " t" : ""), w = b ? `<button class="${c}" data-w="${BYW.get(b)}">${h}</button>` : `<span class="${c}">${h}</span>`; return e ? `<span class="grp">${w}<span class="pt" lang="zh-Hans">${e}</span></span>` : w; }).join("");
function lessonBody(L) {
  const by = [...new Set(L.x.map(n => GR.cards[n].src[1]))];
  return `<h2 class="lt">${zh(L.t)}</h2><div class="prose lp">${L.p.map(p => `<p>${zh(p)}</p>`).join("")}</div>
    <div class="pats">${L.f.map(([a, x, e]) => `<div><b>${zh(a)}</b><div class="sent back">${spoken(x, L.m)}</div><span class="dim">${esc(e)}</span></div>`).join("")}</div>
    <h3 class="lh">How people say it</h3><ul class="exs">${L.x.map(n => { const c = GR.cards[n]; return `<li><button class="ico" data-a="sent" data-i="${GBASE + n}" aria-label="Play this sentence">${icon("say")}</button><div><div class="sent back">${spoken(c.t, L.m)}</div><p>${esc(c.e)}</p></div></li>`; }).join("")}</ul>
    <p class="dim small">These sentences were written by people who list Chinese as their native language on <a href="https://tatoeba.org" target="_blank" rel="noopener">Tatoeba</a> (CC BY 2.0 FR): ${by.map(esc).join(", ")}. Tap any word for its meaning.</p>`;
}
function toast(msg, act, fn) {
  toastEl.innerHTML = `<span>${esc(msg)}</span>${act ? `<button>${esc(act)}</button>` : ""}`; toastEl.hidden = false;
  if (act) toastEl.querySelector("button").onclick = () => { toastEl.hidden = true; fn(); };
  clearTimeout(toast.t); toast.t = setTimeout(() => toastEl.hidden = true, act ? 8000 : 2200);
}
const STATE = c => !c || c.s === 0 ? ["Not yet", ""] : c.s === 1 ? ["Learning", "r"] : c.s === 4 ? ["Known", "y"] : c.s === 5 ? ["Binned", ""] : solid(c) ? ["Solid", "y"] : ["Learned", "y"];

/* ---------- screens ---------- */
let tab = "study";
const TABS = [["study", "Study"], ["gram", "Grammar"], ["words", "Words"], ["stats", "Progress"], ["set", "Settings"]];
function render() {
  if (!DECK.length) return;
  document.documentElement.dataset.zh = prefs.zh;
  nav.hidden = $("ch").hidden = session.on;
  nav.innerHTML = TABS.map(([k, l]) => `<button data-tab="${k}"${k === tab ? ' aria-current="page"' : ""}>${icon(k)}${l}</button>`).join("");
  tip.hidden = true;
  if (session.on) return session.lesson ? drawLesson() : drawCard();
  ({ study: drawHome, gram: drawGrammar, words: drawWords, stats: drawStats, set: drawSettings })[tab]();
}

function drawHome() {
  if (mustWait()) {
    view.innerHTML = `<div class="wrap" style="padding-block:40px"><h2>Loading your progress</h2><p class="dim" style="margin-top:8px">${esc(store.status())}</p>${WEB ? `<button class="btn soft" data-tab="set" style="margin-top:16px">Settings</button>` : ""}</div>`; return;
  }
  const o = opts(), q = SRS.queues(cards, { ...o, skip: o.skip }), t = tally(today());
  const nxt = words().findIndex(c => !c || c.s === 0), known = words().filter(learned).length, started = cards.some(Boolean), L = lessonDue(), fw = q.fresh.filter(i => !isG(i)), fg = q.fresh.length - fw.length;
  const word = nxt < 0 ? DECK[DECK.length - 1] : DECK[fw[0] ?? nxt];
  const todo = q.learn.length + q.rev.length + q.fresh.length + (L ? 1 : 0), done = !todo;
  const mins = Math.max(1, Math.round((q.fresh.length * 4 + q.rev.length * 1.15 + q.learn.length * 1.6 + (L ? 22 : 0)) * 9 / 60));
  const title = !started ? "Your first sentence is one character long" : done ? (t.r ? "Done for today" : "Nothing due right now") : fw.length ? `${plural(fw.length, "new word")} today` : q.rev.length + q.learn.length + fg ? `${plural(q.rev.length + q.learn.length + fg, "card")} to review` : "One grammar lesson today";
  const line = !started ? "Every sentence after it adds one new word to the ones you already have." : done ? `You know ${plural(known, "word")}. Now go watch or read something in Chinese.` : `About ${plural(mins, "minute")}. You know ${plural(known, "word")} so far.`;
  view.innerHTML = `<div class="band"><div class="wrap">${grid(word.w)}<div><h1>${title}</h1><p>${line}</p></div></div></div>
  <div class="wrap" style="padding-bottom:28px">
    <div class="counts num"><div><b class="cN">${q.fresh.length}</b>New</div><div><b class="cL">${q.learn.length}</b>Learning</div><div><b class="cR">${q.rev.length}</b>Due</div></div>
    ${done ? `<button class="btn big" data-a="more"${nxt < 0 ? " disabled" : ""}>Learn ${Math.min(5, DECK.length - known) || 5} more today</button>` : `<button class="btn big" data-a="start">${t.r ? "Keep studying" : "Study now"}</button>`}
    ${L ? `<div class="row" style="margin-top:20px"><div><b>Today's grammar</b><p class="dim small">${esc(L.t)}</p></div><button class="btn soft" data-les="${GR.lessons.indexOf(L)}">Read it</button></div>` : ""}
    <div class="row"${L ? "" : ' style="margin-top:20px"'}><div><b>New words a day</b><p class="dim small" id="pace">${pace()}</p></div>${stepper("perDay", prefs.perDay, "New words a day")}</div>
    ${!started ? `<div class="row"><div><b>Already know some Chinese?</b><p class="dim small">Skip past the words you have.</p></div><button class="btn soft" data-tab="set">Skip ahead</button></div>` : ""}
    ${WEB && !store.gh ? `<div class="row"><div><b>Keep your progress everywhere</b><p class="dim small">Sign in once on each phone or computer.</p></div><button class="btn soft" data-a="account">Sign in</button></div>` : ""}
    <p class="dim small" id="sync" style="padding-top:14px;border-top:1px solid var(--line)">${esc(store.status())}</p></div>`;
}
function pace() {
  const left = DECK.length - words().filter(c => c && c.s !== 0).length;
  if (!left) return "You've started every word.";
  if (!prefs.perDay) return "Paused. Reviews keep coming, so you won't lose what you have.";
  const d = new Date(); d.setDate(d.getDate() + Math.ceil(left / prefs.perDay));
  return `All 2,500 started by ${d.toLocaleDateString("en-US", { month: "long", year: "numeric" })}.`;
}
const CAP = { perDay: 100, gram: 5 };
const stepper = (k, v, label) => `<div class="step" role="group" aria-label="${label}"><button data-step="${k}" data-by="-1" aria-label="Fewer">−</button><input id="in-${k}" class="num" type="number" inputmode="numeric" min="0" max="${CAP[k] || 9999}" value="${v}" data-num="${k}" aria-label="${label}"><button data-step="${k}" data-by="1" aria-label="More">+</button></div>`;
function setNum(k, v) {
  v = Math.max(0, Math.min(CAP[k] || 9999, Math.round(v) || 0));
  if (prefs[k] !== v) { prefs[k] = v; store.pref(); }
  if (tab === "study") { const f = document.activeElement?.id; drawHome(); if (f) $(f)?.focus(); }
  else { const e = $("in-" + k); if (e) e.value = v; }
}

/* grammar */
const TENSE = [["The past", ["le", "shide", "guo", "gang", "before", "yesterday"]], ["Happening now", ["zai", "zhengzai", "zhe"]], ["The future", ["future", "soon", "tomorrow"]]];
let lesson = null;
function drawGrammar() {
  const G = GR.lessons; if (lesson !== null) {
    const L = G[lesson], b = begun(L), n = own(L).length;
    view.innerHTML = `<div class="wrap les"><button class="btn soft back1" data-a="lessons">All lessons</button>${lessonBody(L)}
      <div class="acts">${b ? `<p class="dim small">Its ${n} cards are in your reviews.</p><button class="btn soft" data-a="restart">Start its cards over</button>` : `<button class="btn big" data-a="addcards">Add its ${n} cards now</button>${L.at > reach() ? `<p class="dim small">You haven't met all the words in it yet. It comes up by itself after word ${L.at}.</p>` : ""}`}</div></div>`; return;
  }
  const n = reach(), did = G.filter(begun).length, at = k => G.findIndex(L => L.k === k);
  view.innerHTML = `<div class="wrap" style="padding-top:20px;padding-bottom:30px"><h2>Grammar, one pattern at a time</h2>
    <p style="margin-top:8px;max-width:62ch">A lesson turns up in your study once you've learned every word in its sentences. Read it, then its cards join your reviews. ${did ? `You've started ${did} of ${G.length}.` : `There are ${G.length}, and you can read any of them now.`}</p>
    <div class="tense"><p><b>Looking for tenses?</b> Mandarin doesn't have any. Verbs never change. Time words and a few small markers do the work.</p>${TENSE.map(([t, ks]) => `<div><span>${t}</span><div>${ks.map(k => `<button class="btn soft" data-les="${at(k)}">${SHORT[k].replace(/[\u4e00-\u9fff…]+/g, m => `<span lang="zh-Hans">${m}</span>`)}</button>`).join("")}</div></div>`).join("")}</div>
    <ul class="wl gl">${G.map((L, i) => { const b = begun(L), s = b ? ["Started", "y"] : L.at <= n ? ["Ready", "r"] : ["After word " + L.at, ""]; return `<li><button data-les="${i}"><span class="dim num small">${i + 1}</span><span class="g">${esc(L.t)}</span><span class="pill ${s[1]}">${s[0]}</span></button></li>`; }).join("")}</ul></div>`;
}
const SHORT = { le: "Done: 了", shide: "When, where, how: 是…的", guo: "Ever: 过", gang: "Just now: 刚", before: "Used to: 以前", yesterday: "Yesterday", zai: "Doing: 在", zhengzai: "Right now: 正在", zhe: "Staying that way: 着", future: "Will, going to: 会, 要", soon: "About to: 快…了", tomorrow: "Tomorrow" };
function drawLesson() {
  const L = session.lesson;
  view.innerHTML = `<div class="top"><button class="ico" data-a="stop" aria-label="Stop studying">${icon("x")}</button><div class="mid">Grammar</div><span class="ico"></span></div>
  <div class="wrap les" style="flex:1">${lessonBody(L)}<p class="small dim" id="amsg" role="status"></p></div>
  <div class="dock"><div class="two"><button class="btn soft" data-a="gknown">I know this already</button><button class="btn big" data-a="gotit">Show me the cards</button></div></div>`;
}

function drawCard() {
  const i = session.i, r = rec(i), c = cards[i], st = c ? c.s : 0, now = Date.now(), q = session.q, back = session.back;
  const on = st === 0 ? 0 : st === 2 ? 2 : 1, n = [q.fresh.length, q.learn.length, q.rev.length];
  const hide = !back && prefs.front === "listen";
  const total = session.undo.filter(u => u.graded).length, showHint = back && (tally(today()).r || 0) < 12 && Object.keys(days).length <= 3;
  view.innerHTML = `<div class="top"><button class="ico" data-a="stop" aria-label="Stop studying">${icon("x")}</button>
    <div class="mid num" aria-label="${n[0]} new, ${n[1]} learning, ${n[2]} due">${n.map((x, k) => `<span class="${["cN", "cL", "cR"][k]} ${k === on ? "on" : ""}">${x}</span>`).join("")}</div>
    <button class="ico" data-a="undo" aria-label="Undo"${total ? "" : " disabled"}>${icon("undo")}</button><button class="ico" data-a="menu" aria-label="Card options">${icon("more")}</button></div>
  <div class="card">
    ${hide ? `<p class="hidden">Listen first. The sentence is hidden.</p>` : sentence(i, back)}
    ${back ? `<p class="en">${esc(r.e)}</p>${wordPanel(i)}` : ""}
    <div class="say"><button class="btn soft" id="play" data-a="play">${icon("say")}Play</button><button class="btn soft" data-a="slow">${icon("slow")}Slow</button></div>
    <p class="small dim" id="amsg" role="status"></p>
  </div>
  <div class="dock"><div>${back
    ? `${showHint ? `<p class="hint">Did you understand the sentence? That's all you're grading.</p>` : ""}<div class="grades">${[["Again", "I didn't get it"], ["Hard", "Got it with effort, or slightly wrong"], ["Good", "Understood it"], ["Easy", "Instant"]].map(([l, h], g) => `<button class="g${g}" data-g="${g}" title="${h} (${g + 1})">${l}<small>${SRS.label(c, g, now, i)}</small></button>`).join("")}</div>`
    : `<button class="btn big" data-a="show">Show answer</button>`}</div></div>`;
}

function menu() {
  const i = session.i, r = rec(i);
  sheet(`<div class="hd"><h2>${isG(i) ? "Card" : `<span lang="zh-Hans">${r.w}</span>`} options</h2><button class="ico" data-a="close" aria-label="Close">${icon("x")}</button></div><div class="acts">
    <button class="btn soft" data-a="bury">Skip until tomorrow</button>
    <button class="btn soft" data-a="known">I already know this${isG(i) ? "" : " word"}</button>
    <button class="btn soft" data-a="bin">Bin this card</button></div>
    <p class="dim small">Binning is fine. If a card annoys you, drop it: you'll meet ${isG(i) ? "the pattern" : "the word"} again. You can restore it from ${isG(i) ? "its lesson" : "Words"}.</p>`);
}
function sheet(html) { dlg.innerHTML = `<div class="sheet">${html}</div>`; if (!dlg.open) dlg.showModal(); }

/* words */
let find = { q: "", f: "all" }, shown = 0, list = [];
const plain = s => s.normalize("NFD").replace(/[\u0300-\u036f’\s]/g, "").toLowerCase();
function drawWords() {
  view.innerHTML = `<div class="wrap" style="padding-top:20px;padding-bottom:30px"><h2>2,500 words, most common first</h2>
    <div class="find"><input id="wq" type="search" placeholder="Search" aria-label="Search by character, pinyin or English" autocomplete="off" value="${esc(find.q)}">
    <select id="wf" aria-label="Show">${[["all", "All words"], ["learned", "Learned"], ["solid", "Solid"], ["learning", "Learning"], ["new", "Not yet"], ["hard", "Often missed"], ["bin", "Binned"]].map(([k, l]) => `<option value="${k}"${find.f === k ? " selected" : ""}>${l}</option>`).join("")}</select></div>
    <p class="dim small" id="wn"></p><ul class="wl" id="wl"></ul><button class="btn soft" id="wm" data-a="morewords" hidden style="width:100%;margin-top:12px">Show more</button></div>`;
  filterWords();
}
function filterWords() {
  const q = plain(find.q.trim()), f = find.f;
  const ok = { all: () => 1, learned, solid, learning: c => c && (c.s === 1 || c.s === 3), new: c => !c || c.s === 0, hard: c => c && c.l >= 3, bin: c => c && c.s === 5 }[f];
  list = []; for (let i = 0; i < DECK.length; i++) { const r = DECK[i]; if (ok(cards[i]) && (!q || r.w.includes(find.q.trim()) || r.k.startsWith(q) || r.g.toLowerCase().includes(find.q.trim().toLowerCase()))) list.push(i); }
  if (q) { const rank = i => { const r = DECK[i], g = r.g.toLowerCase(), t = find.q.trim().toLowerCase(); return r.w === t || r.k === q || g.replace(/^to /, "") === t || g.split(/; |, /).some(x => x.replace(/^to /, "") === t) ? 0 : 1; }; list.sort((a, b) => rank(a) - rank(b) || a - b); }
  shown = 0; $("wl").innerHTML = ""; $("wn").textContent = list.length ? plural(list.length, "word") : q ? "No word matches that. Try pinyin without tones, or a shorter English word." : "Nothing here yet.";
  moreWords();
}
function moreWords() {
  const part = list.slice(shown, shown += 80);
  $("wl").insertAdjacentHTML("beforeend", part.map(i => { const r = DECK[i], [l, k] = STATE(cards[i]); return `<li><button data-w="${i}"><span class="dim num small">${i + 1}</span><span><span class="z" lang="zh-Hans">${r.w}</span><small>${r.p}</small></span><span class="g">${esc(r.g)}</span><span class="pill ${k}">${l}</span></button></li>`; }).join(""));
  $("wm").hidden = shown >= list.length;
}
function wordSheet(i) {
  const r = DECK[i], c = cards[i], [l] = STATE(c); session.sel = null;
  const due = c && c.s === 2 ? `Next review ${c.d <= today() ? "today" : "in " + plural(c.d - today(), "day")}. Seen ${plural(c.r, "time")}, missed ${c.l}.` : c && (c.s === 1 || c.s === 3) ? "Being learned right now." : c && c.s === 4 ? "Marked as known. It won't come up." : c && c.s === 5 ? "Binned. It won't come up." : `Word ${i + 1} in the order.`;
  sheet(`<div class="hd"><div><h2 lang="zh-Hans" style="font-size:44px;font-weight:400;line-height:1.1">${r.w}</h2><p><b>${r.p}</b> ${esc(r.g)}</p></div><button class="ico" data-a="close" aria-label="Close">${icon("x")}</button></div>
    <div>${sentence(i, true).replace(/--fs:[^"]*"/, '--fs:34px"').replace(/<button class="tok/g, '<button disabled class="tok').replace(/ data-tok="[^"]*"/g, "")}<p style="margin-top:8px">${esc(r.e)}</p></div>
    <div class="say" style="justify-content:flex-start"><button class="btn soft" data-a="sent" data-i="${i}">${icon("say")}Sentence</button><button class="btn soft" data-a="word" data-i="${i}">${icon("say")}Word</button></div>
    <p class="dim small">${l}. ${due} ${r.src ? `Sentence by ${esc(r.src[1])}, a native speaker (<a href="https://tatoeba.org/en/sentences/show/${r.src[0]}" target="_blank" rel="noopener">Tatoeba ${r.src[0]}</a>).` : "Sentence written by Claude."}</p>
    <div class="acts">${c && (c.s === 4 || c.s === 5) ? `<button class="btn soft" data-m="0" data-i="${i}">Put it back in the deck</button>` : `<button class="btn soft" data-m="4" data-i="${i}">I already know this word</button><button class="btn soft" data-m="5" data-i="${i}">Bin this card</button>${c && c.s ? `<button class="btn soft" data-m="0" data-i="${i}">Start this word over</button>` : ""}`}</div>`);
}

/* progress */
let range = 90;
function history() {
  const t = today(), ks = Object.keys(days).map(Number), first = ks.length ? Math.min(...ks) : t, out = [];
  let w = 0, m = 0;
  for (let d = first; d <= t; d++) { const x = tally(d); w += x.lw || 0; m += x.mt || 0; out.push({ d, w, m, n: x.n || 0, r: x.r || 0, rp: x.rp || 0, rf: x.rf || 0, ms: x.ms || 0 }); }
  const L = out[out.length - 1]; // the card states are the truth; intervals also cross into "solid" by review only
  L.w = words().filter(learned).length; L.m = words().filter(solid).length;
  return out;
}
const dstr = (d, o = { month: "short", day: "numeric" }) => new Date(d * 86400000).toLocaleDateString("en-US", { ...o, timeZone: "UTC" });
function streak(h) { let n = 0, k = h.length - 1; if (!h[k].r) k--; for (; k >= 0 && h[k].r; k--) n++; return n; }
function drawStats() {
  const h = history(), L = h[h.length - 1], N = DECK.length, known = L.w, sol = L.m, W = words();
  let sp = 0, wr = 0; W.forEach((c, i) => { if (learned(c)) { sp += DECK[i].sp; wr += DECK[i].wr; } });
  const SP = DECK.reduce((a, r) => a + r.sp, 0), WR = DECK.reduce((a, r) => a + r.wr, 0);
  const last30 = h.slice(-30), rp = last30.reduce((a, x) => a + x.rp, 0), rf = last30.reduce((a, x) => a + x.rf, 0), mins = last30.reduce((a, x) => a + x.ms, 0) / 60000, act = last30.filter(x => x.r).length;
  const goal = [25, 50, 100, 250, 500, 750, 1000, 1500, 2000, 2500].find(x => x > known) || N;
  const pct = x => x < 10 ? x.toFixed(1) : Math.round(x);
  view.innerHTML = `<div class="band"><div class="wrap" style="display:block"><div class="hero"><b>${fmt(known)}</b><span>${known >= N ? "words learned. That's all of them." : `of 2,500 words learned. ${plural(goal - known, "word")} to ${fmt(goal)}.`}</span></div>
    <div class="meter" role="img" aria-label="${sol} solid, ${known - sol} learned, ${N - known} to go"><i style="width:${sol / N * 100}%"></i><i class="b" style="width:${(known - sol) / N * 100}%"></i></div>
    <div class="key"><span><i></i>${fmt(sol)} solid (3 weeks or longer between reviews)</span><span><i class="b"></i>${fmt(known - sol)} still settling</span><span><i class="c"></i>${fmt(N - known)} to go</span></div></div></div>
  <div class="wrap" style="padding-bottom:30px">
    <div class="tiles"><div><b>${plural(streak(h), "day")}</b><span>Streak</span></div><div><b>${rp + rf ? Math.round(rp / (rp + rf) * 100) + "%" : "No reviews yet"}</b><span>Reviews remembered, 30 days</span></div><div><b>${act ? Math.max(1, Math.round(mins / act)) + " min" : "0 min"}</b><span>Per study day, 30 days</span></div><div><b>${eta()}</b><span>Last word started, at ${prefs.perDay} a day</span></div></div>
    <section class="ch"><header><h2>How much of real Chinese you know the words for</h2></header>
      <div class="cover"><span>Film and TV speech</span><div class="bar" title="${pct(sp)}% now, ${Math.round(SP)}% at 2,500"><i style="width:${sp}%"></i><u style="left:${SP}%"></u></div><b class="num">${pct(sp)}%</b>
      <span>Written Chinese</span><div class="bar" title="${pct(wr)}% now, ${Math.round(WR)}% at 2,500"><i style="width:${wr}%"></i><u style="left:${WR}%"></u></div><b class="num">${pct(wr)}%</b></div>
      <p class="dim small" style="margin-top:12px;max-width:66ch">Share of running words you've learned. The upright marks show where all 2,500 get you: about ${Math.round(SP)}% of speech and ${Math.round(WR)}% of writing, or roughly 91% and 83% if you can work out compounds built from words you know. Around 8,000 words gets you to 95% of speech.</p></section>
    <section class="ch"><header><h2>Words learned over time</h2><div class="seg" role="group" aria-label="Range">${[[30, "30 days"], [90, "90 days"], [365, "1 year"], [0, "All"]].map(([v, l]) => `<button data-range="${v}" aria-pressed="${v === range}">${l}</button>`).join("")}</div></header><svg class="plot" id="c1" height="220" role="img" aria-label="Words learned over time"></svg>${table("c1t", ["Day", "New", "Learned", "Solid"], h.slice().reverse().filter(x => x.r || x.d === L.d).slice(0, 400).map(x => [dstr(x.d, { month: "short", day: "numeric", year: "numeric" }), x.n, x.w, x.m]))}</section>
    <section class="ch"><header><h2>Every day you studied</h2><span class="dim small">${plural(h.filter(x => x.r).length, "day")} so far</span></header><div class="heat" id="c2"></div></section>
    <section class="ch"><header><h2>Reviews coming up</h2><span class="dim small">Next 30 days, from cards you have now</span></header><svg class="plot" id="c3" height="180" role="img" aria-label="Reviews due over the next 30 days"></svg><div id="c3t"></div></section></div>`;
  line($("c1"), h); heat($("c2"), h); due($("c3"));
}
function eta() { const left = DECK.length - words().filter(c => c && c.s !== 0).length; if (!left) return "Done"; if (!prefs.perDay) return "Paused"; const d = new Date(); d.setDate(d.getDate() + Math.ceil(left / prefs.perDay)); return d.toLocaleDateString("en-US", { month: "short", year: "numeric" }); }
const table = (id, head, rows) => `<details class="t"><summary>Show as a table</summary><div class="tb"><table id="${id}"><thead><tr>${head.map(x => `<th>${x}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(x => `<td>${x}</td>`).join("")}</tr>`).join("")}</tbody></table></div></details>`;
function nice(max) { if (max <= 4) return [4, 2]; const p = 10 ** Math.floor(Math.log10(max)); for (const s of [0.25, 0.5, 1, 2, 2.5, 5]) { const st = s * p; if (st >= 1 && Number.isInteger(st) && max / st <= 4) return [Math.ceil(max / st) * st, st]; } return [p * 10, p * 5]; }
function showTip(e, b, rest) { tip.replaceChildren(); const s = document.createElement("b"); s.textContent = b; tip.append(s, rest); tip.hidden = false; const w = tip.offsetWidth, hh = tip.offsetHeight; tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, e.clientX - w / 2)) + "px"; tip.style.top = Math.max(8, e.clientY - hh - 16) + "px"; }
function line(svg, all) {
  const h = range ? all.slice(-range) : all, W = svg.clientWidth, H = 220, l = 40, r = 54, t = 12, b = 26;
  const [top, st] = nice(Math.max(...h.map(x => x.w), 1)), n = h.length, X = k => l + (n < 2 ? (W - l - r) : k / (n - 1) * (W - l - r)), Y = v => H - b - v / top * (H - t - b);
  let g = ""; for (let v = 0; v <= top; v += st) g += `<line x1="${l}" x2="${W - r}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${l - 8}" y="${Y(v) + 4}" text-anchor="end">${fmt(v)}</text>`;
  const path = k => h.map((x, j) => (j ? "L" : "M") + X(j).toFixed(1) + " " + Y(x[k]).toFixed(1)).join("");
  const E = h[n - 1];
  if (n > 1) g += `<path d="${path("w")}L${X(n - 1)} ${Y(0)}L${X(0)} ${Y(0)}Z" fill="var(--blue)" opacity=".1"/><path d="${path("w")}" fill="none" stroke="var(--blue)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
  g += `<circle cx="${X(n - 1)}" cy="${Y(E.w)}" r="5" fill="var(--blue)" stroke="var(--bg)" stroke-width="2"/><text x="${X(n - 1) + 10}" y="${Y(E.w) + 5}" style="fill:var(--ink);font-weight:700">${fmt(E.w)}</text>`;
  if (n > 1) g += `<text x="${l}" y="${H - 6}">${dstr(h[0].d)}</text>`; g += `<text x="${W - r}" y="${H - 6}" text-anchor="end">Today</text><line id="xh" y1="${t}" y2="${H - b}" stroke="var(--dim)" visibility="hidden"/>`;
  svg.innerHTML = g;
  svg.onpointermove = e => { const k = Math.max(0, Math.min(n - 1, Math.round((e.clientX - svg.getBoundingClientRect().left - l) / (W - l - r) * (n - 1)))) || 0, x = h[n < 2 ? 0 : k], c = svg.querySelector("#xh"); c.setAttribute("x1", X(n < 2 ? 0 : k)); c.setAttribute("x2", X(n < 2 ? 0 : k)); c.setAttribute("visibility", "visible"); showTip(e, plural(x.w, "word"), `${fmt(x.m)} solid, ${dstr(x.d)}`); };
  svg.onpointerleave = () => { tip.hidden = true; svg.querySelector("#xh").setAttribute("visibility", "hidden"); };
}
function heat(box, h) {
  const t = today(), by = new Map(h.map(x => [x.d, x])), c = 15, p = 3, wd = d => (new Date(d * 86400000).getUTCDay() + 6) % 7;
  const weeks = Math.max(26, Math.min(53, Math.ceil((t - h[0].d + 7) / 7))), s = t - wd(t) - (weeks - 1) * 7, W = 34 + weeks * (c + p), mx = Math.max(20, ...h.map(x => x.r));
  let g = "", lastM = "";
  for (let d = s; d <= t; d++) { const w = Math.floor((d - s) / 7), y = 20 + wd(d) * (c + p), x = 34 + w * (c + p), r = (by.get(d) || {}).r || 0, k = r ? Math.min(4, Math.ceil(r / mx * 4)) : 0;
    if (wd(d) === 0) { const m = dstr(d, { month: "short" }); if (m !== lastM && (w === 0 || w < weeks - 1)) { if (w > 0 || new Date(d * 864e5).getUTCDate() < 22) g += `<text x="${x}" y="13">${m}</text>`; lastM = m; } }
    g += `<rect x="${x}" y="${y}" width="${c}" height="${c}" rx="3" fill="var(--h${k})" data-d="${d}" data-r="${r}"/>`; }
  ["Mon", "", "Wed", "", "Fri", "", ""].forEach((n, k) => { if (n) g += `<text x="0" y="${20 + k * (c + p) + 12}">${n}</text>`; });
  box.innerHTML = `<svg width="${W}" height="${20 + 7 * (c + p)}" class="plot" style="width:${W}px" role="img" aria-label="Cards answered per day">${g}</svg>`; box.scrollLeft = W;
  box.onpointermove = box.onpointerdown = e => { const q = e.target.closest("rect"); if (!q) { tip.hidden = true; return; } showTip(e, plural(+q.dataset.r, "answer"), dstr(+q.dataset.d, { weekday: "short", month: "short", day: "numeric" })); };
  box.onpointerleave = () => tip.hidden = true;
}
function due(svg) {
  const t = today(), n = Array(30).fill(0); for (const c of cards) if (c && c.s === 2) { const k = Math.max(0, c.d - t); if (k < 30) n[k]++; } else if (c && (c.s === 1 || c.s === 3)) n[0]++;
  const W = svg.clientWidth, H = 180, l = 34, b = 24, top0 = 12, [top, st] = nice(Math.max(...n, 1)), sw = (W - l) / 30, bw = Math.min(24, sw - 2), Y = v => H - b - v / top * (H - b - top0);
  let g = ""; for (let v = 0; v <= top; v += st) g += `<line x1="${l}" x2="${W}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${l - 8}" y="${Y(v) + 4}" text-anchor="end">${fmt(v)}</text>`;
  n.forEach((v, k) => { const x = l + k * sw + (sw - bw) / 2, y = Y(v), hh = H - b - y, r = Math.min(4, hh, bw / 2); if (v) g += `<path d="M${x} ${H - b}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + bw - r}Q${x + bw} ${y} ${x + bw} ${y + r}V${H - b}Z" fill="var(--blue)"/>`; g += `<rect x="${l + k * sw}" y="0" width="${sw}" height="${H - b}" fill="transparent" data-k="${k}"/>`; });
  g += `<text x="${l}" y="${H - 5}">Today</text><text x="${W}" y="${H - 5}" text-anchor="end">${dstr(t + 29)}</text>`; svg.innerHTML = g;
  svg.onpointermove = svg.onpointerdown = e => { const q = e.target.closest("rect"); if (q) showTip(e, plural(n[q.dataset.k], "card"), +q.dataset.k ? dstr(t + +q.dataset.k, { weekday: "short", month: "short", day: "numeric" }) : "Today"); };
  svg.onpointerleave = () => tip.hidden = true;
  $("c3t").innerHTML = table("c3tt", ["Day", "Cards"], n.map((v, k) => [k ? dstr(t + k) : "Today", v]));
}

/* settings */
let confirmOut = false;
function drawSettings() {
  const sel = (k, o) => `<select id="st-${k}" data-pref="${k}" aria-label="${k}">${o.map(([v, l]) => `<option value="${v}"${String(prefs[k]) === String(v) ? " selected" : ""}>${l}</option>`).join("")}</select>`;
  const kn = words().filter(c => c && c.s === 4).length;
  view.innerHTML = `<div class="wrap set" style="padding-bottom:40px">${WEB ? accountRows() : ""}<h2>Daily amount</h2>
    <div class="row"><div><span class="l">New words a day</span><p>Change it whenever you like. Zero pauses new words and keeps reviews going.</p></div>${stepper("perDay", prefs.perDay, "New words a day")}</div>
    <div class="row"><div><span class="l">Most reviews in a day</span><p>Anything over this waits until tomorrow.</p></div>${stepper("revMax", prefs.revMax, "Most reviews in a day")}</div>
    <div class="row"><div><span class="l">Grammar lessons a day</span><p>Each one adds four or so cards. Zero turns them off. You can still read them under Grammar.</p></div>${stepper("gram", prefs.gram, "Grammar lessons a day")}</div>
    <h2>Cards and sound</h2>
    <div class="row"><div><span class="l">When a card appears</span></div>${sel("front", [["both", "Read and listen"], ["read", "Read first"], ["listen", "Listen first"]])}</div>
    <div class="row"><div><label for="st-again">Say it again with the answer</label><p>Plays the new word, then the sentence.</p></div><input type="checkbox" class="sw" id="st-again" data-check="again"${prefs.again ? " checked" : ""}></div>
    <div class="row"><div><span class="l">Speed</span></div>${sel("rate", [[0.7, "Slow"], [0.85, "Relaxed"], [1, "Normal"], [1.15, "Fast"]])}</div>
    <div class="row"><div><span class="l">Characters</span></div>${sel("zh", [["kai", "Textbook"], ["hei", "Screen"]])}</div>
    <h2>Skip ahead</h2>
    <div class="row"><div><label for="skipn">I know the first</label><p>Marks the most common words as known, so you start further in. ${kn ? `${plural(kn, "word")} marked as known now.` : "Look through Words to find your level."}</p></div><div style="display:flex;gap:8px;align-items:center;flex:none"><input id="skipn" type="number" inputmode="numeric" min="0" max="2500" placeholder="0" style="width:84px"><button class="btn soft" data-a="skip">Mark</button></div></div>
    ${kn ? `<div class="row"><div><span class="l">Put known words back</span></div><button class="btn soft" data-a="unskip">Undo all ${fmt(kn)}</button></div>` : ""}
    <h2>How to use it</h2><div class="prose">
    <p>Look at the sentence and listen. Try to understand it, then say it out loud. Show the answer and grade one thing: did you understand? You don't have to recite a definition or match the English.</p>
    <p><b>Again</b> if you didn't get it, or only nearly. <b>Hard</b> if it took real effort or you were slightly off. <b>Good</b> if you understood it; most answers should be this. <b>Easy</b> if it was instant. Missing around one in ten is healthy.</p>
    <p>Each sentence holds one word you haven't met, built on the ones before it. That follows two people who learned languages to a near-native level mostly through input: <a href="https://www.antimoon.com/how/usingsm-makeitems-sentence.htm">Antimoon</a>, who put sentences on the front and meanings on the back and kept them short, and <a href="http://www.alljapaneseallthetime.com/blog/popping-bubblewrap-tips-for-better-srs-sentence-items/">All Japanese All The Time</a>, whose Chinese cards ran 6 to 8 characters. All but one of these stay within 10.</p>
    <p>Both treated cards as the small part. The cards stop words leaking away; hours of shows, music and reading are what turn them into Chinese. If you're short on time, cut new words to zero before you cut those.</p>
    <p>Tap any word on the back of a card to see its meaning. Tones are written as spoken for 不 and 一. Two third tones in a row are written normally, though you'll hear the first one rise.</p></div>
    <h2>Keyboard</h2><div class="prose"><p>Space shows the answer, then counts as Good. 1 to 4 grade. R replays, S plays slowly, W says the word, Z undoes.</p></div>
    <h2>Where this comes from</h2><div class="prose"><p>Word order blends how often words turn up in film subtitles (SUBTLEX-CH) and in general Chinese text (wordfreq). The first few dozen are rearranged so that real sentences are possible from the start. Every sentence in the grammar lessons, and ${fmt(DECK.filter(r => r.src).length)} of the word cards, come from <a href="https://tatoeba.org" target="_blank" rel="noopener">Tatoeba</a> contributors who say Chinese is their native language (CC BY 2.0 FR, some converted to simplified characters). Claude wrote the other sentences, the explanations and most of the English. Tap a word under Words to see who wrote its sentence. Single words are spoken by native speakers: Yue Tan, and Chen Wang for a few, recorded with Nicolas Vion and Hugo Pierre Lopez for <a href="https://github.com/hugolpz/audio-cmn" target="_blank" rel="noopener">Audio-CMN</a> (<a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">CC BY-SA 4.0</a>, trimmed and levelled). About 250 words they didn't record, and every full sentence, use one computer voice (Qwen3-TTS). Simplified characters, mainland pronunciation.</p></div>
    ${WEB ? "" : `<p class="dim small" id="sync">${esc(store.status())}</p>`}</div>`;
  if (WEB) offline.show();
}

/* account, backup and offline audio: only in the copy hosted on GitHub Pages */
const HOSTUSER = /^([a-z0-9-]+)\.github\.io$/i.test(location.hostname) ? location.hostname.split(".")[0] : "";
const KEYURL = "https://github.com/settings/personal-access-tokens/new?name=Mandarin+cards&description=Lets+the+flashcard+app+save+progress+as+gists&expires_in=none&gists=write";
function accountRows() {
  const c = GH.creds;
  return `<h2>Your progress</h2>
    <div class="row"><div><span class="l">${c ? "Signed in as " + esc(c.user) : "Not signed in"}</span><p id="sync">${esc(store.status())}</p></div>${c ? store.failed === "key" ? `<button class="btn soft" data-a="newkey">New key</button>` : `<button class="btn soft" data-a="syncnow">Sync now</button>` : `<button class="btn soft" data-a="account">Sign in</button>`}</div>
    ${c ? `<div class="row"><div><span class="l">Earlier versions</span><p>GitHub keeps every save, so you can always go back.</p></div><a class="btn soft" target="_blank" rel="noopener" href="https://gist.github.com/${encodeURIComponent(c.user)}/${encodeURIComponent(c.gist)}/revisions">Open</a></div>` : ""}
    <div class="row"><div><span class="l">Backup file</span><p>A copy of your progress to keep wherever you like.</p></div><div style="display:flex;gap:8px;flex:none"><button class="btn soft" data-a="backup">Save</button><button class="btn soft" data-a="restore">Load</button></div></div>
    <div class="row"><div><span class="l">Use without internet</span><p id="off"></p></div><button class="btn soft" data-a="getaudio" id="offb">Download</button></div>
    ${c ? `<div class="row"><div><span class="l">Sign out</span><p>Removes your progress and key from this device.</p></div><button class="btn soft" data-a="signout">Sign out</button></div>` : ""}`;
}
const PHRASE = () => { // five random words from the deck's own English, about 50 bits
  const w = [...new Set(DECK.map(r => r.g.split(/[;,(]/)[0].trim().toLowerCase()).filter(g => /^[a-z]{3,9}$/.test(g)))], r = crypto.getRandomValues(new Uint32Array(5));
  return [...r].map(n => w[n % w.length]).join(" ");
};
const WHY = {
  offline: "Can't reach GitHub. Check your connection and try again.", limit: "GitHub asked us to slow down. Try again in a few minutes.", 401: "GitHub didn't accept that key. Copy the whole thing, starting with github_pat_.",
  403: "That key isn't allowed to save. Make it with the button above, without changing the permissions.", 404: "That key isn't allowed to save. Make it with the button above, without changing the permissions.",
  nouser: "There's no GitHub account with that name.", none: "This account isn't set up yet. Use First time here.", password: "That password doesn't match.",
  mismatch: "You've set this up before with a different password. Use that one, or tick the box to replace it."
};
function accountSheet(first) {
  const u = (GH.creds && GH.creds.user) || HOSTUSER, head = t => `<div class="hd"><h2>${t}</h2><button class="ico" data-a="close" aria-label="Close" type="button">${icon("x")}</button></div>`;
  dlg.innerHTML = first ? `<form class="sheet acct" id="fset">${head("First time here")}
    <p>Do this once, on any device. It takes about two minutes, and a computer is easiest.</p>
    <div><b>1. Make a key</b><p class="dim small">GitHub opens with everything filled in. Scroll down, press Generate token, and copy it. The key can only save notes called gists. It can't touch your code.</p><a class="btn soft" href="${KEYURL}" target="_blank" rel="noopener">Open GitHub</a></div>
    <label><b>2. Paste the key</b><input id="ghkey" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="github_pat_…" required></label>
    <input id="ghuser" autocomplete="username" value="${esc(u)}" hidden>
    <label><b>3. Choose a password</b><span class="dim small">You'll type this on every new device, so write it down. Nobody can reset it for you. The suggested one is hard to guess.</span><input id="ghpw" type="text" autocomplete="new-password" autocapitalize="off" spellcheck="false" minlength="14" value="${GH.creds ? "" : PHRASE()}" required></label>
    <label class="ck" id="fgl" hidden><input type="checkbox" id="forgot"> I forgot the old password. Replace it.</label>
    <p id="aerr" class="err" role="alert" hidden></p><button class="btn big" id="ago">Finish</button><button class="btn soft" type="button" data-a="haveacct">I've already set this up</button></form>`
  : `<form class="sheet acct" id="fin">${head("Sign in")}
    <label><b>GitHub username</b><input id="ghuser" autocomplete="username" autocapitalize="off" spellcheck="false" value="${esc(u)}" required></label>
    <label><b>Your app password</b><span class="dim small">The one you chose here, not your GitHub password.</span><input id="ghpw" type="password" autocomplete="current-password" required></label>
    <p id="aerr" class="err" role="alert" hidden></p><button class="btn big" id="ago">Sign in</button><button class="btn soft" type="button" data-a="firsttime">First time here</button></form>`;
  if (!dlg.open) dlg.showModal();
  dlg.querySelector("form").onsubmit = async e => {
    e.preventDefault(); const go = $("ago"), err = $("aerr"), label = go.textContent; if (go.disabled) return;
    go.disabled = true; go.textContent = first ? "Setting up…" : "Signing in…"; err.hidden = true;
    try {
      if (first) await GH.setUp($("ghkey").value, $("ghpw").value, store.snapshot(), $("forgot").checked); else await GH.signIn($("ghuser").value, $("ghpw").value);
      dlg.close(); store.failed = false; store.late = false; store.gh = true; store.claim(GH.creds.user.toLowerCase()); store.mode = "wait"; render(); await store.sync(); offline.auto();
      toast(store.failed ? "Signed in, but GitHub isn't answering yet" : "Signed in");
    } catch (x) {
      err.textContent = WHY[x.code] || "That didn't work. Try again."; err.hidden = false; if (x.code === "mismatch") $("fgl").hidden = false;
      go.disabled = false; go.textContent = label; if (!x.code) console.error(x);
    }
  };
}
async function saveBackup() {
  const f = new File([JSON.stringify(store.snapshot())], `mandarin-cards-${SRS.dayKey(today())}.json`, { type: "application/json" });
  if (matchMedia("(pointer:coarse)").matches && navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === "AbortError") return; } }
  const a = document.createElement("a"); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
function loadBackup() {
  const i = document.createElement("input"); i.type = "file"; i.accept = ".json,application/json"; i.onchange = async () => {
    let j; try { j = JSON.parse(await i.files[0].text()); if (!j || !j.c || typeof j.c !== "object") throw 0; } catch { toast("That isn't a backup from this app"); return; }
    const n = Object.keys(j.c).filter(k => k < DECK.length && learned(unpack(j.c[k]))).length, d = new Date(j.saved);
    dlg.innerHTML = `<div class="sheet"><div class="hd"><h2>Load this backup?</h2><button class="ico" data-a="close" aria-label="Close">${icon("x")}</button></div><p>${isNaN(d) ? "" : `Saved ${d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}. `}It has ${plural(n, "learned word")}.</p>
      <div class="acts"><button class="btn soft" id="bmerge">Add it to what's here<br><span class="dim small">For each card, the newest answer wins.</span></button><button class="btn soft" id="brep">Go back to it<br><span class="dim small">Every card returns to how it was in the file.</span></button></div></div>`;
    if (!dlg.open) dlg.showModal();
    const done = () => { store.ahead({}); store.mirrorNow(); store.soon(); dlg.close(); render(); toast("Backup loaded"); };
    $("bmerge").onclick = () => { store.absorb(j); done(); };
    $("brep").onclick = () => {
      const t = Date.now(); store.absorb({ days: j.days });
      cards.forEach((c, k) => { if (j.c[k]) cards[k] = { ...unpack(j.c[k]), t }; else if (c) cards[k] = { ...SRS.blank(), t }; });
      session.undo = []; done();
    };
  }; i.click();
}
// Keeps every recording on the device, so the app works on a plane or behind a bad connection.
const offline = {
  n: 0, on: false, get list() { return this.urls ||= [...new Set([...DECK.keys(), ...GR.cards.map((_, n) => GBASE + n)].map(i => new URL("audio/" + sound.name(i) + ".mp3", location.href).href))]; }, get all() { return this.list.length; }, name: "msc-audio-1",
  can: () => WEB && "caches" in window && !!navigator.serviceWorker,
  async count() { try { const w = new Set(this.list); this.n = (await (await caches.open(this.name)).keys()).filter(r => w.has(r.url)).length; } catch { this.n = 0; } return this.n; },
  async show() {
    if (!$("off")) return; if (!this.can()) { $("off").textContent = "This browser can't keep the app offline."; $("offb").hidden = true; return; }
    if (!this.on) await this.count(); const e = $("off"); if (!e) return;
    e.textContent = this.n >= this.all ? "Everything is on this device: all cards and all recordings." : this.on ? `Saving recordings: ${Math.round(this.n / this.all * 100)}% of 41 MB.` : `The cards are saved. Recordings: ${Math.round(this.n / this.all * 100)}% of 41 MB.`;
    $("offb").hidden = this.on || this.n >= this.all;
  },
  auto() { if (this.can() && !(navigator.connection && navigator.connection.saveData)) this.run(); },
  async run() {
    if (this.on || !this.can()) return; this.on = true; await this.count(); this.show();
    try {
      const c = await caches.open(this.name), have = new Set((await c.keys()).map(r => r.url)), want = new Set(this.list), at = Math.floor(Math.max(0, words().findIndex(x => !x || !x.s)) / 10);
      for (const u of have) if (!want.has(u)) await c.delete(u); // recordings that have since been replaced
      const g = this.list.filter(u => /\/h\d+\.mp3$/.test(u)), d = this.list.filter(u => !g.includes(u)), list = [...d.slice(at, at + 5), ...g, ...d.slice(at + 5), ...d.slice(0, at)].filter(u => !have.has(u));
      const work = async () => { while (list.length) { const u = list.shift(), r = await fetch(u); if (!r.ok) throw new Error(r.status); await c.put(u, r.clone()); this.n++; if (this.n % 5 === 0) this.show(); } };
      await Promise.all([work(), work()]);
    } catch { /* picked up again next time the app opens or comes back online */ }
    this.on = false; await this.count(); this.show();
  }
};

/* ---------- events ---------- */
const ACT = {
  start, more() { prefs.extra = extraNow() + Math.min(5, DECK.length); prefs.extraDay = today(); store.pref(); start(); },
  stop: stopStudy, undo, show: reveal, menu,
  play() { sound.ready || sound.unlock(); sound.play([[session.i, "s"]]); }, slow() { sound.ready || sound.unlock(); sound.play([[session.i, "s"]], 0.65); },
  word(b) { sound.ready || sound.unlock(); sound.play([[+b.dataset.i, "w"]]); }, sent(b) { sound.ready || sound.unlock(); sound.play([[+b.dataset.i, "s"]]); },
  async account() { accountSheet(false); if (!HOSTUSER) return; const b = await GH.box(HOSTUSER).catch(() => 1); if (b === null && dlg.open && $("fin") && !$("ghpw").value) accountSheet(true); },
  firsttime() { accountSheet(true); }, haveacct() { accountSheet(false); }, newkey() { accountSheet(true); },
  syncnow() { store.sync(); store.badge(); }, backup: saveBackup, restore: loadBackup, getaudio() { offline.run(); },
  async signout(b) {
    b.disabled = true; await store.sync(); b.disabled = false;
    if (store.pending() && !confirmOut) { confirmOut = true; setTimeout(() => confirmOut = false, 8000); toast("Some progress hasn't reached GitHub yet. Press again to sign out and lose it."); return; }
    confirmOut = false; store.signOut(); render(); toast("Signed out");
  },
  lessons() { lesson = null; render(); view.scrollTop = 0; },
  addcards() { startLesson(GR.lessons[lesson]); render(); toast("Added. They're next in your study."); },
  restart() { startLesson(GR.lessons[lesson]); render(); toast("Its cards start over"); },
  gotit() { sound.ready || sound.unlock(); startLesson(session.lesson); advance(); }, gknown() { startLesson(session.lesson, SRS.KNOWN); session.opened = false; advance(); },
  peek(b) { dlg.innerHTML = `<div class="sheet"><div class="hd"><span></span><button class="ico" data-a="close" aria-label="Close">${icon("x")}</button></div>${lessonBody(GR.lessons[+b.dataset.l])}</div>`; if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0; },
  close() { dlg.close(); }, bury() { dlg.close(); bury(); },
  known() { dlg.close(); mark(session.i, SRS.KNOWN); advance(); }, bin() { dlg.close(); mark(session.i, SRS.BINNED); advance(); },
  morewords: moreWords,
  skip() {
    const n = Math.max(0, Math.min(DECK.length, Math.round(+$("skipn").value) || 0)); let k = 0, now = Date.now(); if (!n) return;
    for (let i = 0; i < n; i++) if (!cards[i] || cards[i].s === 0) { cards[i] = { ...SRS.blank(), s: SRS.KNOWN, t: now }; store.card(i); k++; }
    if (k) bump(today(), { lw: k, mt: k }); render(); toast(`${plural(k, "word")} marked as known`);
  },
  unskip() { let k = 0, now = Date.now(); words().forEach((c, i) => { if (c && c.s === 4) { cards[i] = { ...SRS.blank(), t: now }; store.card(i); k++; } }); if (k) bump(today(), { lw: -k, mt: -k }); render(); toast(`${plural(k, "word")} back in the deck`); }
};
document.addEventListener("click", e => {
  const b = e.target.closest("button"); if (e.target === dlg) { dlg.close(); return; } if (!b || b.disabled) return; const d = b.dataset;
  if (d.les !== undefined) { tab = "gram"; lesson = +d.les; sound.stop(); render(); view.scrollTop = 0; }
  else if (d.tab) { tab = d.tab; lesson = null; sound.stop(); render(); view.scrollTop = 0; }
  else if (d.a) ACT[d.a](b);
  else if (d.g) grade(+d.g);
  else if (d.tok) { session.sel = d.tok === rec(session.i).w ? null : d.tok; const j = bare(d.tok); drawCard(); if (j) sound.play([[BYW.get(j), "w"]]); }
  else if (d.step) setNum(d.step, prefs[d.step] + +d.by * (d.step === "revMax" ? 10 : 1));
  else if (d.w) wordSheet(+d.w);
  else if (d.m) { const i = +d.i; mark(i, +d.m); dlg.close(); if (tab === "words") { const top = view.scrollTop, n = shown; filterWords(); while (shown < n) moreWords(); view.scrollTop = top; } toast(["Back in the deck", "", "", "", "Marked as known", "Binned"][+d.m], "Undo", undo); }
  else if (d.range !== undefined) { range = +d.range; const top = view.scrollTop; render(); view.scrollTop = top; }
});
document.addEventListener("input", e => { if (e.target.id === "wq") { find.q = e.target.value; clearTimeout(ACT.t); ACT.t = setTimeout(filterWords, 120); } });
document.addEventListener("change", e => {
  const d = e.target.dataset;
  if (e.target.id === "wf") { find.f = e.target.value; filterWords(); }
  else if (d.num) setNum(d.num, e.target.value);
  else if (d.pref) { prefs[d.pref] = d.pref === "rate" ? +e.target.value : e.target.value; store.pref(); document.documentElement.dataset.zh = prefs.zh; }
  else if (d.check) { prefs[d.check] = e.target.checked; store.pref(); }
});
document.addEventListener("keydown", e => {
  if (!session.on || session.lesson || dlg.open || e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase(), fn = k === " " || k === "enter" ? () => session.back ? grade(2) : reveal() : session.back && "1234".includes(k) ? () => grade(+k - 1) : { r: ACT.play, s: ACT.slow, w: () => session.back && !isG(session.i) && sound.play([[session.i, "w"]]), z: undo, u: undo }[k];
  if (fn && !(k === "enter" && e.target.closest("button"))) { e.preventDefault(); if (!e.repeat) fn(); }
});
if (WEB) {
  addEventListener("online", () => { store.sync(); offline.auto(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) store.sync(); });
  setInterval(() => { if (!document.hidden && !session.on) store.sync(); }, 90000);
  if (navigator.serviceWorker) navigator.serviceWorker.register("sw.js").then(() => navigator.serviceWorker.ready).then(() => { if (cards.some(Boolean)) offline.auto(); }).catch(() => {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}
const leave = () => { store.mirrorNow(); store.flush(); };
addEventListener("pagehide", leave);
let lastDay = today();
// An app left open shows the new day by itself: on the minute, and as soon as it comes back to the front.
function newDay() { if (document.hidden || session.on || dlg.open || today() === lastDay) return; lastDay = today(); render(); }
document.addEventListener("visibilitychange", () => { if (document.hidden) leave(); else newDay(); });
addEventListener("pageshow", newDay); addEventListener("focus", newDay); setInterval(newDay, 30000);
let rz; addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(() => { if (!session.on && tab === "stats") render(); }, 150); });

/* ---------- start ---------- */
async function boot(was) {
  if (was && was.tab) { tab = was.tab; find = was.find || find; range = was.range ?? range; }
  for (let n = 0; ; n++) {
    try { const [a, b] = await Promise.all(["cards.json", "grammar.json"].map(async f => { const r = await fetch(f); if (!r.ok) throw new Error(r.status); return r.json(); })); DECK = a; GR = b; break; }
    catch (e) { $("boot").textContent = "The card list didn't load. Trying again…"; await new Promise(r => setTimeout(r, Math.min(15000, 1000 * 2 ** n))); }
  }
  DECK.forEach((r, i) => { r.k = plain(r.p); BYW.set(r.w, i); });
  cards = Array(GBASE + GR.cards.length).fill(null); store.loadMirror(); render(); store.connect();
}
const hot = window.claude && window.claude.hot;
if (hot && hot.snapshot) hot.snapshot(() => ({ tab, find, range }));
if (hot && hot.ready) hot.ready(boot); else boot(hot && hot.data);
}
