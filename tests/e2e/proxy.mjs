import https from "node:https";
import http from "node:http";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname } from "node:path";

// Заглушка Supabase Storage для e2e: файлы на диске в /tmp/e2e-storage (права проверяются SQL-тестами отдельно)
const STORE = "/tmp/e2e-storage";
function storage(req, res, cors) {
  const url = new URL(req.url, "https://e2e.supabase.co");
  const p = decodeURIComponent(url.pathname.replace(/^\/storage\/v1/, ""));
  const send = (code, body, type = "application/json") => {
    res.writeHead(code, { ...cors, "content-type": type });
    res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  };
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const body = Buffer.concat(chunks);
    let m;
    if ((m = p.match(/^\/object\/sign\/([^/]+)\/(.+)$/)) && req.method === "POST") {
      return send(200, { signedURL: `/object/sign/${m[1]}/${encodeURIComponent(m[2]).replace(/%2F/g, "/")}?token=e2e` });
    }
    if ((m = p.match(/^\/object\/sign\/([^/]+)\/(.+)$/)) && req.method === "GET") {
      const f = `${STORE}/${m[1]}/${m[2]}`;
      return existsSync(f) ? send(200, readFileSync(f), "application/octet-stream") : send(404, { error: "not found" });
    }
    if ((m = p.match(/^\/object\/(?:authenticated\/)?([^/]+)\/(.+)$/)) && req.method === "GET") {
      const f = `${STORE}/${m[1]}/${m[2]}`;
      return existsSync(f) ? send(200, readFileSync(f), "application/octet-stream") : send(404, { error: "not found" });
    }
    if ((m = p.match(/^\/object\/([^/]+)\/(.+)$/)) && (req.method === "POST" || req.method === "PUT")) {
      const f = `${STORE}/${m[1]}/${m[2]}`;
      mkdirSync(dirname(f), { recursive: true });
      // supabase-js шлёт файл как multipart (FormData) или сырой поток — сохраняем сам файл
      const b = (req.headers["content-type"] ?? "").match(/multipart\/form-data; *boundary=(.+)$/);
      let file = body;
      if (b) {
        // файл — последняя часть формы
        const end = body.lastIndexOf(`\r\n--${b[1]}--`);
        const start = body.lastIndexOf(`--${b[1]}\r\n`, end);
        file = body.subarray(body.indexOf("\r\n\r\n", start) + 4, end);
      }
      writeFileSync(f, file);
      return send(200, { Key: `${m[1]}/${m[2]}`, Id: m[2] });
    }
    if ((m = p.match(/^\/object\/([^/]+)$/)) && req.method === "DELETE") return send(200, []);
    return send(404, { error: "no route" });
  });
}
const routes = [["/rest/v1", 3001], ["/auth/v1", 9999]];
https.createServer({ key: readFileSync("key.pem"), cert: readFileSync("cert.pem") }, (req, res) => {
  if (req.url.startsWith("/storage/v1") && req.method !== "OPTIONS") {
    return storage(req, res, { "access-control-allow-origin": req.headers.origin ?? "*", "access-control-allow-credentials": "true" });
  }
  const r = routes.find(([p]) => req.url.startsWith(p)) ?? (req.url.startsWith("/storage/v1") ? ["/storage/v1", 0] : null);
  if (!r) { res.writeHead(404); res.end("no route"); return; }
  const path = req.url.slice(r[0].length) || "/";
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "access-control-allow-origin": req.headers.origin ?? "*",
      "access-control-allow-headers": req.headers["access-control-request-headers"] ?? "*",
      "access-control-allow-methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS",
      "access-control-allow-credentials": "true",
      "access-control-max-age": "600",
    });
    res.end(); return;
  }
  const up = http.request({ host: "127.0.0.1", port: r[1], path, method: req.method, headers: { ...req.headers, host: `127.0.0.1:${r[1]}` } }, (u) => {
    const h = { ...u.headers, "access-control-allow-origin": req.headers.origin ?? "*", "access-control-allow-credentials": "true", "access-control-expose-headers": "content-range, x-total-count" };
    res.writeHead(u.statusCode, h); u.pipe(res);
  });
  up.on("error", (e) => { res.writeHead(502); res.end(String(e)); });
  req.pipe(up);
}).listen(443, "127.0.0.1", () => console.log("proxy up"));
