// Local preview of withsoza.com plus the /homes proxy.
//   npm run dev
//   IDX_SEARCH_ENABLED=1 npm run dev
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { handleHomesRequest } from "../lib/homes-proxy.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const port = Number(process.env.PORT || 4173);
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

function safeFile(urlPath) {
  const decoded = decodeURIComponent((urlPath || "/").split("?")[0]);
  let rel = decoded === "/" ? "index.html" : decoded.replace(/^\/+/, "");
  if (rel.includes("..")) return null;
  const abs = path.resolve(root, rel);
  if (!abs.startsWith(root + path.sep) && abs !== root) return null;
  return abs;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || "/", `http://127.0.0.1:${port}`);
  const p = url.pathname.replace(/\/+$/, "") || "/";
  if (p === "/homes" || p.startsWith("/homes/") || p === "/api/idx") {
    return handleHomesRequest(req, res);
  }
  const file = safeFile(p);
  if (!file) {
    res.writeHead(400);
    res.end("Bad path");
    return;
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }
    res.writeHead(200, { "content-type": TYPES[path.extname(file).toLowerCase()] || "application/octet-stream" });
    res.end(data);
  });
});

server.listen(port, "127.0.0.1", () => {
  const flag = process.env.IDX_SEARCH_ENABLED || "(unset, coming soon)";
  console.log(`withsoza local preview: http://127.0.0.1:${port}/`);
  console.log(`  /homes  IDX_SEARCH_ENABLED=${flag}`);
});
