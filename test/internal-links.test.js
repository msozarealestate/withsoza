"use strict";

// Every internal href/src in the public HTML, plus sitemap <loc>s and the
// coming-soon page, must resolve to a file in this repo or a known route
// (/homes, /api/idx). There are no separate Spanish HTML pages; English
// and Spanish copy live on the same documents, and those are all scanned.
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { comingSoonHtml } = require("../lib/homes-proxy");

const ROOT = path.resolve(__dirname, "..");
const SITE_ORIGIN = "https://withsoza.com";

// Live production (and this repo) is a flat Vercel static root: buyers.html,
// sellers.html, investors.html, and styles.css sit next to index.html.
// /homes and /api/idx are provided by api/homes-proxy.js via vercel.json.
const KNOWN_ROUTES = new Set(["/homes", "/api/idx", "/api/homes-proxy"]);

// Referenced in Open Graph / Twitter / JSON-LD on every page, but the file
// is not in the repo and already 404s on production. Not invented here.
const KNOWN_MISSING_SOCIAL = new Set(["/og-image.jpg"]);

const HTML_FILES = ["index.html", "buyers.html", "sellers.html", "investors.html"];

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

function fileUrl(rel) {
  return rel === "index.html" ? `${SITE_ORIGIN}/` : `${SITE_ORIGIN}/${rel}`;
}

function idsIn(html) {
  const ids = new Set();
  for (const m of html.matchAll(/\bid=["']([^"']+)["']/gi)) ids.add(m[1]);
  return ids;
}

function extractRefs(html) {
  const refs = [];
  const re = /\b(?:href|src|action)\s*=\s*["']([^"']+)["']/gi;
  let m;
  while ((m = re.exec(html))) refs.push({ attr: m[0].split("=")[0].trim().toLowerCase(), value: m[1] });
  const meta = /<(?:meta)\b[^>]*(?:property|name)\s*=\s*["'](og:url|og:image|twitter:image)["'][^>]*>/gi;
  while ((m = meta.exec(html))) {
    const tag = m[0];
    const c = /\bcontent\s*=\s*["']([^"']+)["']/i.exec(tag);
    if (c) refs.push({ attr: m[1], value: c[1] });
  }
  return refs;
}

function pathnameOf(resolved) {
  const u = new URL(resolved);
  let p = u.pathname;
  if (p.length > 1 && p.endsWith("/")) p = p.slice(0, -1);
  return p || "/";
}

function existsOnSite(pathname) {
  if (pathname === "/") return fs.existsSync(path.join(ROOT, "index.html"));
  if (KNOWN_ROUTES.has(pathname) || pathname.startsWith("/homes/")) return true;
  const rel = pathname.replace(/^\//, "");
  if (!rel || rel.includes("..")) return false;
  return fs.existsSync(path.join(ROOT, rel));
}


describe("internal links resolve to existing files or routes", () => {
  const htmlByPath = new Map();
  for (const rel of HTML_FILES) {
    const html = read(rel);
    htmlByPath.set(rel === "index.html" ? "/" : `/${rel}`, html);
    htmlByPath.set(rel === "index.html" ? "/index.html" : `/${rel}`, html);
  }
  htmlByPath.set("/homes", comingSoonHtml({ almost: false }));

  const pages = HTML_FILES.map((rel) => ({ rel, html: read(rel), base: fileUrl(rel) }));
  pages.push({ rel: "coming-soon (lib/homes-proxy.js)", html: comingSoonHtml({ almost: false }), base: `${SITE_ORIGIN}/homes` });
  pages.push({ rel: "coming-soon almost-ready (lib/homes-proxy.js)", html: comingSoonHtml({ almost: true }), base: `${SITE_ORIGIN}/homes` });

  it("has no leftover /pages/ or parent-directory asset paths in public HTML", () => {
    for (const { rel, html } of pages) {
      assert.doesNotMatch(html, /pages\/(?:buyers|sellers|investors)\.html/, rel);
      assert.doesNotMatch(html, /href=["']\.\.\/(?:styles\.css|index\.html)/, rel);
    }
    const sitemap = read("sitemap.xml");
    assert.doesNotMatch(sitemap, /\/pages\//);
  });

  it("every internal href/src/action and sitemap loc resolves", () => {
    const failures = [];
    const seenSocial = [];

    for (const { rel, html, base } of pages) {
      for (const { attr, value } of extractRefs(html)) {
        if (!value || value.startsWith("data:") || value.startsWith("mailto:") || value.startsWith("tel:") || value.startsWith("javascript:")) continue;
        let resolved;
        try {
          resolved = new URL(value, base);
        } catch {
          failures.push(`${rel}: unparsable ${attr}="${value}"`);
          continue;
        }
        if (resolved.protocol === "http:" || resolved.protocol === "https:") {
          if (resolved.hostname !== "withsoza.com" && resolved.hostname !== "www.withsoza.com") continue;
        } else if (resolved.protocol && resolved.protocol !== "http:" && resolved.protocol !== "https:") {
          continue;
        }
        const pathname = pathnameOf(resolved);
        if (KNOWN_MISSING_SOCIAL.has(pathname)) {
          seenSocial.push(`${rel}: ${attr}="${value}"`);
          continue;
        }
        if (!existsOnSite(pathname)) {
          failures.push(`${rel}: ${attr}="${value}" -> ${pathname} (missing)`);
          continue;
        }
        if (resolved.hash) {
          const id = decodeURIComponent(resolved.hash.slice(1));
          const targetPath = pathname === "/index.html" ? "/" : pathname;
          const targetHtml = htmlByPath.get(targetPath);
          if (targetHtml && !idsIn(targetHtml).has(id)) {
            failures.push(`${rel}: ${attr}="${value}" hash #${id} not found on ${targetPath}`);
          }
        }
      }
    }

    const locRe = /<loc>([^<]+)<\/loc>/g;
    const sitemap = read("sitemap.xml");
    let loc;
    while ((loc = locRe.exec(sitemap))) {
      const resolved = new URL(loc[1], SITE_ORIGIN);
      assert.equal(resolved.hostname, "withsoza.com");
      const pathname = pathnameOf(resolved);
      if (!existsOnSite(pathname)) failures.push(`sitemap.xml: <loc>${loc[1]}</loc> -> ${pathname} (missing)`);
    }

    assert.deepEqual(failures, [], failures.join("\n"));
    assert.ok(seenSocial.length > 0, "expected to observe the known-missing og-image.jpg references");
  });

  it("scans every public HTML file (there are no separate Spanish documents)", () => {
    // Bilingual copy lives on the homepage; buyers/sellers/investors are English
    // pages with the same nav. Guard against a future file being added and skipped.
    const listed = new Set(HTML_FILES);
    for (const name of fs.readdirSync(ROOT)) {
      if (name.endsWith(".html")) assert.ok(listed.has(name), `unscanned HTML file: ${name}`);
    }
    assert.match(read("index.html"), /se habla espa/i);
  });
});
