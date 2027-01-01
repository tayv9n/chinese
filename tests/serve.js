const http = require("http"), fs = require("fs"), p = require("path"), R = p.join(__dirname, "..");
const T = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".mp3": "audio/mpeg", ".woff2": "font/woff2", ".png": "image/png", ".webmanifest": "application/manifest+json" };
module.exports = port => http.createServer((q, s) => {
  let u = q.url.split("?")[0]; if (!u.startsWith("/chinese/")) { s.writeHead(404); return s.end(); }
  u = u.slice(9) || "index.html"; fs.readFile(p.join(R, u), (e, d) => { s.writeHead(e ? 404 : 200, { "content-type": T[p.extname(u)] || "text/plain" }); s.end(e ? "" : d); });
}).listen(port);
if (require.main === module) module.exports(8130);
