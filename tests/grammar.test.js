// Lessons, their cards, and progress saved before lessons existed. Usage: node tests/grammar.test.js [folder for screenshots]
const { chromium, devices } = require("playwright"), assert = require("assert"), fs = require("fs"), path = require("path"), shots = process.argv[2];
const R = f => JSON.parse(fs.readFileSync(path.join(__dirname, "..", f))), DECK = R("cards.json"), G = R("grammar.json"), BASE = 5000;
// data: every lesson card uses only words taught before the lesson opens, and the recordings are where the files say
const pos = new Map(DECK.map((r, i) => [r.w, i])), at = w => pos.get(w) ?? pos.get(w[0]);
for (const L of G.lessons) { assert(L.x.filter(n => G.cards[n].c).length >= 2, L.k); for (const n of L.x) { const c = G.cards[n]; assert(c.src && c.e && G.lessons[c.l] === L); for (const [t, p] of c.t) if (p && c.c) assert(at(t) < L.at, L.k + " " + t); } }
DECK.forEach((r, i) => { for (const [t, p] of r.t) if (p) assert(at(t) <= i, i + " " + t); });
for (const r of [...DECK.map((r, i) => ({ ...r, f: String(Math.floor(i / 10)).padStart(3, "0") + "c" })), ...G.cards.map((r, i) => ({ ...r, f: "h" + String(Math.floor(i / 10)).padStart(2, "0") }))]) { const z = fs.statSync(path.join(__dirname, "../audio", r.f + ".mp3")).size; for (let k = 0; k < r.a.length; k += 2) assert(r.a[k + 1] > 500 && r.a[k] + r.a[k + 1] <= z); }
require("./serve.js")(8131);
(async () => {
  const b = await chromium.launch(), errs = [], URL_ = "http://localhost:8131/chinese/";
  const open = async (o, seed) => { const c = await b.newContext({ serviceWorkers: "block", ...o }); if (seed) await c.addInitScript(s => { if (!localStorage.getItem("msc:data")) localStorage.setItem("msc:data", s); }, JSON.stringify(seed)); await c.route("https://api.github.com/**", r => r.fulfill({ status: 404, body: "{}" })); const p = await c.newPage(); p.on("pageerror", e => errs.push(e.message)); p.on("console", m => m.type() === "error" && !/Failed to load/.test(m.text()) && errs.push(m.text())); await p.goto(URL_); await p.waitForSelector(".band"); return p; };
  const shot = (p, n) => shots && p.screenshot({ path: `${shots}/${n}.png` });
  const state = p => p.evaluate(() => { dispatchEvent(new Event("pagehide")); return JSON.parse(localStorage.getItem("msc:data")); });
  const day = await (async () => { const p = await open({}); const d = await p.evaluate(() => SRS.dayOf(Date.now())); await p.context().close(); return d; })();

  // 1. Brand new: seven words, and the lesson they unlock comes straight after them.
  let p = await open(devices["iPhone 13"]); await p.click("[data-a=start]"); assert(await p.$(".card"));
  for (let k = 0; k < 7; k++) { await p.click("[data-a=show]"); await p.click('[data-g="3"]'); }
  await p.waitForSelector(".les"); assert.match(await p.textContent(".lt"), /How a Chinese sentence works/); await shot(p, "g1-lesson");
  await p.click("[data-a=gotit]"); await p.waitForSelector(".card"); await p.click("[data-a=show]"); await p.waitForTimeout(300); await shot(p, "g2-card");
  await p.click(".back .tok"); assert(await p.$(".word .grid")); await p.click('[data-g="3"]');
  await p.click("[data-a=stop]"); let m = await state(p);
  assert.equal(m.c[BASE][0], 2); assert.equal(m.c[BASE + 1][0], 0); assert.equal(m.c[BASE + 1][7], day); assert.equal(Object.values(m.days[day])[0].n, 7); assert.equal(Object.values(m.days[day])[0].gn, 1); assert.equal(Object.values(m.days[day])[0].lw, 7);
  assert.match(await p.textContent(".band p"), /You know 7 words/);
  await p.reload(); await p.waitForSelector(".band"); await p.click("[data-a=start]"); for (let k = 0; k < 3; k++) { await p.click("[data-a=show]"); await p.click('[data-g="3"]'); } await p.waitForSelector("[data-a=more]"); assert.match(await p.textContent("h1"), /Done for today/);
  await p.click("[data-tab=stats]"); assert.equal(await p.textContent(".hero b"), "7"); await p.click("[data-tab=gram]"); await shot(p, "g3-list"); assert.match(await p.textContent(".gl"), /Started/);
  await p.click('.gl [data-les="5"]'); await shot(p, "g4-read"); await p.click(".zi button"); assert(await p.$("dialog[open]")); await p.click("[data-a=close]"); await p.click("[data-a=lessons]"); assert(await p.$(".gl")); await p.context().close();

  // 2. Progress from before lessons: 40 words, some due. Nothing changes; one lesson a day opens the session.
  const c = {}, now = Date.now(); for (let i = 0; i < 40; i++) c[i] = [2, day + (i % 4 ? 5 : 0), 6, 2.5, 4, 0, 0, day - 9, now - 864e5];
  const seed = { uid: null, c, days: { [day - 1]: { old: { n: 7, r: 20, rp: 9, rf: 1, lw: 40, ms: 9e4, u: now - 864e5 } } }, prefs: { perDay: 7, revMax: 200, front: "both", again: true, rate: 1, zh: "kai", extra: 0, extraDay: 0, t: 5 }, dc: [], dd: [], dp: false };
  p = await open({ viewport: { width: 1280, height: 800 }, colorScheme: "dark" }, seed); m = await state(p); assert.deepEqual(m.c, JSON.parse(JSON.stringify(c))); assert.match(await p.textContent(".band p"), /You know 40 words/); await shot(p, "g5-home-dark");
  await p.click("[data-a=start]"); await p.waitForSelector(".les"); await shot(p, "g6-lesson-dark"); await p.click("[data-a=gknown]"); await p.waitForSelector(".les"); assert.match(await p.textContent(".lt"), /是/); await p.click("[data-a=gotit]"); await p.waitForSelector(".card");
  for (let k = 0; k < 200 && await p.$("[data-a=show]"); k++) { await p.click("[data-a=show]"); await p.click('[data-g="3"]'); }
  assert(!(await p.$(".les"))); m = await state(p); for (let i = 0; i < 40; i++) assert(m.c[i][4] >= 4 && m.c[i][7] === day - 9); assert.equal(Object.keys(m.c).filter(i => i >= BASE).length, 8);
  await p.click("[data-tab=set]"); await p.click('[data-step="gram"][data-by="-1"]'); await p.click("[data-tab=study]"); assert(!(await p.textContent("#view")).includes("Today's grammar")); await p.context().close();
  assert.deepEqual(errs, []); await b.close(); console.log("grammar: all passed"); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
