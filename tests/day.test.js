// The day changes at local midnight, on a closed app and on an open one, and nothing already saved is lost.
// OLD_SRS=path/to/an/older/srs.js studies the first evening on that version, to check the upgrade.
const assert = require("assert"), fs = require("fs"), { chromium, devices } = require("playwright");
require("./serve.js")(8132);
(async () => {
  const b = await chromium.launch(), errs = [];
  for (const timezoneId of ["America/New_York", "Asia/Shanghai", "Pacific/Auckland"]) {
    const c = await b.newContext({ ...devices["iPhone 13"], serviceWorkers: "block", timezoneId }); let old = process.env.OLD_SRS;
    await c.route("https://api.github.com/**", r => r.fulfill({ status: 404, body: "{}" }));
    await c.route("**/srs.js*", r => old ? r.fulfill({ contentType: "text/javascript", body: fs.readFileSync(old, "utf8") }) : r.continue());
    const off = { "America/New_York": "-05:00", "Asia/Shanghai": "+08:00", "Pacific/Auckland": "+13:00" }[timezoneId], at = s => new Date(s + off);
    const p = await c.newPage(); p.on("pageerror", e => errs.push(e.message)); await p.clock.install({ time: at("2027-01-01T18:00:00") });
    const go = async () => { await p.goto("http://localhost:8132/chinese/"); await p.waitForSelector(".band"); };
    const counts = async () => (await p.$$eval(".counts b", x => x.map(e => +e.textContent))).join(" ");
    const state = () => p.evaluate(() => { dispatchEvent(new Event("pagehide")); return JSON.parse(localStorage.getItem("msc:data")); });
    const learn = async n => { for (let k = 0; k < n; k++) { await p.click("[data-a=show]"); await p.click('[data-g="2"]'); } };
    await go(); await p.click("[data-a=start]"); await learn(3); await p.click("[data-a=stop]"); await p.clock.runFor(11 * 60000); await p.click("[data-a=start]"); await learn(3); await p.click("[data-a=stop]");
    assert.equal(await counts(), "4 0 0"); const before = await state();
    await p.clock.setSystemTime(at("2027-01-02T03:21:00")); if (old) { await go(); console.log(timezoneId, "old version at 03:21:", await counts()); old = null; }
    await go(); assert.equal(await counts(), "7 0 3"); const after = await state(); assert.deepEqual(after.c, before.c); assert.deepEqual(after.days, before.days);
    await p.click("[data-tab=stats]"); assert.equal(await p.textContent(".hero b"), "3"); await p.click("[data-tab=study]");
    await p.click("[data-a=start]"); for (let k = 0; k < 60 && await p.$("[data-a=show],[data-a=gotit]"); k++) { if (await p.$("[data-a=gotit]")) await p.click("[data-a=gotit]"); else { await p.click("[data-a=show]"); await p.click('[data-g="3"]'); } }
    await p.waitForSelector("[data-a=more]");
    // left open over midnight, nobody touches it
    await p.clock.setSystemTime(at("2027-01-02T23:59:00")); await p.clock.runFor(90000); assert.match(await counts(), /^7 /);
    await c.close();
  }
  assert.deepEqual(errs, []); await b.close(); console.log("day: all passed"); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
