/* Progress storage on the learner's own GitHub account.
   - A SECRET gist holds progress.json. GitHub keeps every earlier version of it.
   - A PUBLIC gist holds the GitHub key, encrypted with the learner's password (PBKDF2 + AES-GCM). That is what lets
     any device sign in with a username and password. The key can only touch gists, never repositories. */
const GH = {
  API: "https://api.github.com", DATA: "mandarin-cards-progress.json", LOGIN: "mandarin-cards-login.json", ROUNDS: 1000000,
  creds: null,        // {user, token, gist, login, salt, k}
  load() { try { this.creds = JSON.parse(localStorage.getItem("msc:gh")); } catch { this.creds = null; } return this.creds; },
  save(c) { this.creds = c; localStorage.setItem("msc:gh", JSON.stringify(c)); },
  forget() { this.creds = null; localStorage.removeItem("msc:gh"); },

  async call(path, { token, method = "GET", body } = {}) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 30000);
    try {
      const h = { Accept: "application/vnd.github+json" };
      if (token) h.Authorization = "Bearer " + token;
      if (body) h["Content-Type"] = "application/json";
      const r = await fetch(this.API + path, { method, headers: h, cache: "no-store", signal: ctl.signal, body: body ? JSON.stringify(body) : undefined });
      if (!r.ok) {
        const limited = r.status === 429 || (r.status === 403 && (r.headers.get("x-ratelimit-remaining") === "0" || r.headers.get("retry-after")));
        throw Object.assign(new Error("GitHub " + r.status), { code: limited ? "limit" : r.status });
      }
      return await r.json();
    } catch (e) { throw e.code && typeof e.code !== "string" || e.code === "limit" ? e : Object.assign(new Error("offline"), { code: "offline" }); }
    finally { clearTimeout(t); }
  },
  async text(g, name) {
    const f = g.files && g.files[name]; if (!f) return null;
    if (!f.truncated) return f.content;
    const r = await fetch(f.raw_url, { cache: "no-store" }).catch(() => null);
    if (!r || !r.ok) throw Object.assign(new Error("offline"), { code: "offline" });
    return r.text();
  },
  async find(path, name, token) {
    for (let p = 1; p <= 10; p++) {
      const l = await this.call(`${path}?per_page=100&page=${p}`, { token });
      const g = l.find(x => x.files && x.files[name]); if (g) return g.id;
      if (l.length < 100) return null;
    }
    return null;
  },

  b64: u => { let s = ""; for (const x of new Uint8Array(u)) s += String.fromCharCode(x); return btoa(s); },
  un64: s => Uint8Array.from(atob(s), c => c.charCodeAt(0)),
  async derive(pw, salt, n) {
    const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw.normalize("NFKC").trim()), "PBKDF2", false, ["deriveBits"]);
    return this.b64(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: this.un64(salt), iterations: n }, k, 256));
  },
  aes(k, use) { return crypto.subtle.importKey("raw", this.un64(k), "AES-GCM", false, [use]); },
  async lock(k, obj) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    return { iv: this.b64(iv), data: this.b64(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await this.aes(k, "encrypt"), new TextEncoder().encode(JSON.stringify(obj)))) };
  },
  async unlock(k, b) { return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: this.un64(b.iv) }, await this.aes(k, "decrypt"), this.un64(b.data)))); },

  async box(user, token) { // the encrypted sign-in record, or null if this account has none
    const id = await this.find(`/users/${encodeURIComponent(user)}/gists`, this.LOGIN, token); if (!id) return null;
    return { id, ...JSON.parse(await this.text(await this.call("/gists/" + id, { token }), this.LOGIN)) };
  },
  async putBox(c, token) {
    const note = "The sign-in record for Mandarin sentence cards. The key inside is encrypted with your password. Deleting this signs new devices out.";
    const body = { description: note, files: { [this.LOGIN]: { content: JSON.stringify({ v: 1, rounds: c.rounds, salt: c.salt, ...await this.lock(c.k, { token: c.token, gist: c.gist }) }, null, 1) } } };
    if (c.login) try { await this.call("/gists/" + c.login, { token, method: "PATCH", body }); return c.login; } catch (e) { if (e.code !== 404) throw e; }
    return (await this.call("/gists", { token, method: "POST", body: { ...body, public: true } })).id;
  },
  async newData(token, data) {
    return (await this.call("/gists", { token, method: "POST", body: { description: "My progress in Mandarin sentence cards. The app reads and writes this; please don't delete it.", public: false, files: { [this.DATA]: { content: JSON.stringify(data) } } } })).id;
  },

  async signIn(user, pw) {
    user = user.trim().replace(/^@/, "");
    const b = await this.box(user).catch(e => { throw e.code === 404 ? Object.assign(e, { code: "nouser" }) : e; });
    if (!b) throw Object.assign(new Error("none"), { code: "none" });
    const k = await this.derive(pw, b.salt, b.rounds);
    let s; try { s = await this.unlock(k, b); } catch { throw Object.assign(new Error("password"), { code: "password" }); }
    this.save({ user, token: s.token, gist: s.gist, login: b.id, salt: b.salt, rounds: b.rounds, k });
  },
  // First device, or a new key later on. An existing password has to match unless the learner says they forgot it.
  async setUp(token, pw, data, forgot) {
    token = token.trim();
    const user = (await this.call("/user", { token })).login, old = await this.box(user, token);
    let salt = this.b64(crypto.getRandomValues(new Uint8Array(16))), gist = null, rounds = this.ROUNDS, k;
    if (old && !forgot) {
      salt = old.salt; rounds = old.rounds; k = await this.derive(pw, salt, old.rounds);
      try { gist = (await this.unlock(k, old)).gist; } catch { throw Object.assign(new Error("mismatch"), { code: "mismatch" }); }
      if (gist) await this.call("/gists/" + gist, { token }).catch(e => { if (e.code === 404) gist = null; else throw e; });
    } else k = await this.derive(pw, salt, this.ROUNDS);
    gist ||= await this.find("/gists", this.DATA, token) || await this.newData(token, data);
    const c = { user, token, gist, login: old && old.id, salt, rounds, k };
    c.login = await this.putBox(c, token); this.save(c);
  },
  // The key was replaced, or the progress gist moved, on another device: read the sign-in record again.
  async refresh() {
    const c = this.creds, b = await this.box(c.user); if (!b || b.salt !== c.salt) return false;
    let s; try { s = await this.unlock(c.k, b); } catch { return false; }
    if (s.token === c.token && s.gist === c.gist) return false;
    this.save({ ...c, token: s.token, gist: s.gist, login: b.id }); return true;
  },
  async read() {
    const c = this.creds, t = await this.text(await this.call("/gists/" + c.gist, { token: c.token }), this.DATA);
    if (t === null) return null;
    try { const j = JSON.parse(t); if (!j || typeof j.c !== "object") throw 0; return j; } catch { throw Object.assign(new Error("damaged"), { code: "damaged" }); }
  },
  write(data) { const c = this.creds; return this.call("/gists/" + c.gist, { token: c.token, method: "PATCH", body: { files: { [this.DATA]: { content: JSON.stringify(data) } } } }); },
  async recreate(data) { const c = this.creds; c.gist = await this.newData(c.token, data); c.login = await this.putBox(c, c.token); this.save(c); }
};
