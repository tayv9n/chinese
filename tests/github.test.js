// Runs the real app against a stand-in for GitHub's gist API. Usage: node tests/github.test.js [folder for screenshots]
const { chromium, devices } = require("playwright"), assert = require("assert"), shots = process.argv[2];
const srv = require("./serve.js")(8130), URL_ = "http://localhost:8130/chinese/";
const gh = { user: "tayv9n", tokens: new Set(["github_pat_A"]), gists: new Map(), n: 0, down: false, writes: 0, log: [] };
const LOGIN = "mandarin-cards-login.json", DATA = "mandarin-cards-progress.json";
async function api(route) {
  const q = route.request(), u = new URL(q.url()), m = q.method(), H = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "content-type": "application/json" };
  if (gh.down) return route.abort(); if (m === "OPTIONS") return route.fulfill({ status: 204, headers: H });
  const out = (status, b) => route.fulfill({ status, headers: H, body: JSON.stringify(b) });
  const a = (await q.allHeaders()).authorization, tok = a && a.slice(7); if (tok && !gh.tokens.has(tok)) return out(401, {});
  const b = q.postData() ? JSON.parse(q.postData()) : null, view = (id, full) => { const g = gh.gists.get(id); return { id, public: g.public, files: Object.fromEntries(Object.entries(g.files).map(([k, c]) => [k, full ? { content: c, truncated: false } : { filename: k }])) }; };
  gh.log.push(m + " " + u.pathname);
  if (u.pathname === "/user") return tok ? out(200, { login: gh.user }) : out(401, {});
  let r;
  if ((r = u.pathname.match(/^\/users\/([^/]+)\/gists$/))) return r[1].toLowerCase() === gh.user ? out(200, [...gh.gists.keys()].filter(i => gh.gists.get(i).public).map(i => view(i))) : out(404, {});
  if (u.pathname === "/gists" && m === "GET") return out(200, [...gh.gists.keys()].map(i => view(i)));
  if (u.pathname === "/gists" && m === "POST") { if (!tok) return out(401, {}); const id = "g" + ++gh.n; gh.gists.set(id, { public: !!b.public, files: Object.fromEntries(Object.entries(b.files).map(([k, f]) => [k, f.content])), old: [] }); return out(201, view(id, 1)); }
  if ((r = u.pathname.match(/^\/gists\/(\w+)$/))) {
    const g = gh.gists.get(r[1]); if (!g) return out(404, {});
    if (m === "PATCH") { if (!tok) return out(401, {}); gh.writes++; g.old.push({ ...g.files }); for (const k in b.files) g.files[k] = b.files[k].content; }
    return out(200, view(r[1], 1));
  }
  out(404, {});
}
const data = () => { const g = [...gh.gists.values()].find(g => g.files[DATA]); return g && JSON.parse(g.files[DATA]); };
(async () => {
  const b = await chromium.launch(), errs = [];
  const device = async o => { const c = await b.newContext({ acceptDownloads: true, ...o }); await c.route("https://api.github.com/**", api); return c; };
  const open = async c => { const p = await c.newPage(); p.on("pageerror", e => errs.push(e.message)); p.on("console", m => m.type() === "error" && !/Failed to load resource|ERR_/.test(m.text()) && errs.push(m.text())); await p.goto(URL_); await p.waitForSelector(".band,h2"); return p; };
  const shot = (p, n) => shots && p.screenshot({ path: `${shots}/${n}.png` });
  const sync = p => p.textContent("#sync"), until = async (f, what, ms = 9000) => { const t = Date.now(); for (;;) { if (await f()) return; if (Date.now() - t > ms) throw new Error("timed out: " + what); await new Promise(r => setTimeout(r, 100)); } };
  const answer = async (p, n) => { await p.click("[data-tab=study]").catch(() => {}); if (await p.$("[data-a=start]")) await p.click("[data-a=start]"); else await p.click("[data-a=more]"); for (let k = 0; k < n; k++) { await p.click("[data-a=show]"); await p.click('[data-g="3"]'); if (!(await p.$(".card"))) break; } if (await p.$("[data-a=stop]")) await p.click("[data-a=stop]"); };
  const saved = p => until(async () => /^Saved to/.test(await sync(p)), "saved", 40000);

  // 1. Study signed out, then set up: what was learned before signing in is kept.
  const phone = await device(devices["iPhone 13"]), p = await open(phone);
  await shot(p, "01-home"); assert.match(await sync(p), /this device only/); await answer(p, 2); assert.match(await p.textContent(".band p"), /2 words/);
  await p.click("[data-tab=study]"); await p.click("[data-a=account]"); await p.waitForSelector("#ghpw"); await shot(p, "02-signin"); await p.click("[data-a=firsttime]"); await p.waitForSelector("#fset"); await shot(p, "03-setup");
  const href = await p.getAttribute("#fset a", "href"); assert.match(href, /gists=write/);
  const phrase = await p.inputValue("#ghpw"); assert.equal(phrase.split(" ").length, 5);
  await p.fill("#ghkey", "github_pat_WRONG"); await p.click("#ago"); await p.waitForSelector("#aerr:not([hidden])"); assert.match(await p.textContent("#aerr"), /didn't accept/); await shot(p, "04-wrongkey");
  await p.fill("#ghkey", " github_pat_A\n"); await p.click("#ago"); await p.waitForSelector("#dlg:not([open])", { state: "attached", timeout: 20000 }); await saved(p); await shot(p, "05-signedin");
  assert.equal(Object.keys(data().c).length, 2);
  const pub = [...gh.gists.values()].find(g => g.files[LOGIN]); assert(pub.public && !pub.files[LOGIN].includes("github_pat")); assert.equal([...gh.gists.values()].find(g => g.files[DATA]).public, false);

  // 2. A computer signs in with the password alone.
  const pc = await device({ viewport: { width: 1280, height: 800 } }), q = await open(pc);
  await q.click("[data-a=account]"); await q.fill("#ghuser", "tayv9n"); await q.fill("#ghpw", "not the password"); await q.click("#ago"); await q.waitForSelector("#aerr:not([hidden])"); assert.match(await q.textContent("#aerr"), /doesn't match/);
  await q.fill("#ghpw", phrase); await q.click("#ago"); await until(async () => /2 words/.test(await q.textContent("#view")), "progress on the computer", 20000); await saved(q);
  await answer(q, 1); await saved(q); assert.equal(Object.keys(data().c).length, 3);
  await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await until(async () => /3 words/.test(await p.textContent(".band p")), "phone sees the computer's card");

  // 3. Both study with no connection, then reconnect: both kept, totals add up.
  gh.down = true; await answer(p, 1); await until(async () => /No connection/.test(await sync(p)), "offline message"); await shot(p, "06-offline");
  await q.click("[data-tab=words]"); await q.fill("#wq", "朋友"); await q.waitForTimeout(200); await q.click(".wl button"); await q.click('[data-m="4"]');
  gh.down = false; for (const x of [p, q, p]) { await x.click("[data-tab=set]"); await x.click("[data-a=syncnow]"); await until(async () => /^Saved to/.test(await sync(x)), "back online", 15000); }
  const key = o => Object.keys(o.c).sort().join(), j = data(); assert.equal(Object.keys(j.c).length, 5, key(j)); await shot(q, "07-settings-pc"); await shot(p, "08-settings-phone");

  // 4. Two devices write at the same moment: one overwrites the other on GitHub, the next sync puts it back.
  const g = [...gh.gists.values()].find(g => g.files[DATA]), before = JSON.parse(g.files[DATA]); delete before.c[Object.keys(before.c)[0]]; g.files[DATA] = JSON.stringify(before);
  await p.click("[data-a=syncnow]"); await until(() => Object.keys(data().c).length === 5, "lost card put back");

  // 5. Progress file deleted on GitHub: the app makes a new one and other devices follow.
  for (const [id, x] of gh.gists) if (x.files[DATA]) gh.gists.delete(id);
  await p.click("[data-a=syncnow]"); await until(() => data() && Object.keys(data().c).length === 5, "recreated"); await q.click("[data-a=syncnow]"); await q.waitForTimeout(800); assert.match(await sync(q), /^Saved/); assert.equal([...gh.gists.values()].filter(x => x.files[DATA]).length, 1);

  // 6. A damaged file is never overwritten.
  const d = [...gh.gists.values()].find(x => x.files[DATA]), good = d.files[DATA]; d.files[DATA] = "{oops"; await p.click("[data-a=syncnow]"); await until(async () => /can't be read/.test(await sync(p)), "damaged message"); assert.equal(d.files[DATA], "{oops"); d.files[DATA] = good;

  // 7. Key revoked, new key made with the same password on the phone: the computer picks it up by itself.
  gh.tokens = new Set(["github_pat_B"]); await p.click("[data-a=syncnow]"); await until(async () => /stopped accepting/.test(await sync(p)), "key message"); await p.click("[data-tab=study]"); await p.click("[data-tab=set]");
  await p.click("[data-a=newkey]"); await p.fill("#ghkey", "github_pat_B"); await p.fill("#ghpw", "some other password"); await p.click("#ago"); await p.waitForSelector("#fgl:not([hidden])", { timeout: 15000 }); await p.fill("#ghpw", phrase); await p.click("#ago"); await p.waitForSelector("#dlg:not([open])", { state: "attached", timeout: 15000 }); await saved(p);
  await q.click("[data-a=syncnow]"); await q.waitForTimeout(800); assert.match(await sync(q), /^Saved/); assert.equal([...gh.gists.values()].filter(x => x.files[DATA]).length, 1);

  // 8. Backup out, go back to it after damage done by hand.
  const [dl] = await Promise.all([q.waitForEvent("download"), q.click("[data-a=backup]")]), file = await dl.path(); await q.fill("#skipn", "50"); await q.click("[data-a=skip]");
  const [fc] = await Promise.all([q.waitForEvent("filechooser"), q.click("[data-a=restore]")]); await fc.setFiles({ name: "b.json", mimeType: "application/json", buffer: require("fs").readFileSync(file) }); await q.waitForSelector("#brep"); await shot(q, "09-restore"); await q.click("#brep"); await q.click("[data-tab=study]"); assert.match(await q.textContent(".band p"), /5 words/);

  // 9. No internet at all: the app opens, shows progress, and plays sound from the device.
  await p.evaluate(() => navigator.serviceWorker.ready); await p.click("[data-tab=set]"); await until(async () => /Everything is on this device/.test(await p.textContent("#off")), "recordings saved", 60000);
  await phone.setOffline(true); gh.down = true; await p.reload(); await p.waitForSelector(".band"); assert.match(await p.textContent(".band p"), /words/); await answer(p, 1);
  assert(await p.evaluate(async () => (await (await fetch("audio/249c.mp3")).arrayBuffer()).byteLength > 1000)); assert(await p.evaluate(() => document.fonts.load('20px "LXGW WenKai"').then(f => f.length > 0))); await shot(p, "10-noinet"); gh.down = false; await phone.setOffline(false);
  await p.click("[data-tab=set]"); await p.click("[data-a=syncnow]"); await saved(p);

  // 10. Sign out wipes this device; signing in on a wiped phone brings everything back.
  const n = Object.keys(data().c).length; await p.click("[data-a=signout]"); await until(async () => /Not signed in/.test(await p.textContent("#view")), "signed out"); assert.deepEqual(await p.evaluate(() => [localStorage.getItem("msc:gh"), localStorage.getItem("msc:data")]), [null, null]);
  const fresh = await device(devices["iPhone 13"]), f = await open(fresh); await f.click("[data-a=account]"); await f.fill("#ghuser", "tayv9n"); await f.fill("#ghpw", phrase); await f.click("#ago"); await until(async () => /^Saved/.test(await sync(f)), "restored", 20000);
  await f.waitForTimeout(600); assert.equal(await f.evaluate(() => Object.keys(JSON.parse(localStorage.getItem("msc:data")).c).length), n);

  assert.deepEqual(errs, []); console.log("all passed;", gh.writes, "writes to GitHub"); await b.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
