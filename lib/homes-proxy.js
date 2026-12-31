"use strict";

// Public home search on withsoza.com.
//
// /homes and /homes/* are rewritten to api/homes-proxy.js (see vercel.json).
// The search stays OFF until the Vercel env var IDX_SEARCH_ENABLED is set to
// 1, true, yes, or on. Do not turn that on until MRED has approved the IDX
// display and CloseAssist has IDX_PUBLIC_ENABLED set — otherwise visitors
// see a "coming soon" page (and never CloseAssist's bare 404).
//
// When the flag is on, this proxies to CloseAssist:
//   /homes                      -> https://closeassist.app/homes/miguel-soza
//   /homes/miguel-soza          -> same
//   /homes/miguel-soza/<MLS#>   -> https://closeassist.app/homes/miguel-soza/<MLS#>
//   /api/idx                    -> https://closeassist.app/api/idx
// Relative links and the lead-form POST (/api/idx) keep working because
// those paths are proxied too. Listing photos are already absolute Vercel
// Blob URLs, so they load without a rewrite.
//
// This file never reads or forwards secrets, cookies, or Authorization.

const UPSTREAM_ORIGIN = "https://closeassist.app";
const AGENT_SLUG = "miguel-soza";
const AGENT_BASE = `/homes/${AGENT_SLUG}`;

const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailers",
  "transfer-encoding",
  "upgrade",
  "host",
  "cookie",
  "authorization",
  "content-length",
  "content-encoding",
  "set-cookie",
]);

function flagOn(env = process.env) {
  return /^(1|true|yes|on)$/i.test(String((env && env.IDX_SEARCH_ENABLED) || "").trim());
}

function incomingPath(req) {
  const raw = String((req && req.url) || "/");
  const url = new URL(raw, "http://localhost");
  const fromQs = url.searchParams.get("ws_path");
  if (fromQs && fromQs.startsWith("/") && !fromQs.startsWith("//") && !fromQs.includes("..")) {
    url.searchParams.delete("ws_path");
    const pathname = normalizePath(fromQs);
    return { pathname, search: url.search };
  }
  return { pathname: normalizePath(url.pathname), search: url.search };
}

function normalizePath(p) {
  let path = String(p || "/").split("?")[0];
  if (!path.startsWith("/")) path = `/${path}`;
  path = path.replace(/\/+/g, "/");
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  return path;
}

function mapUpstreamPath(pathname) {
  const p = normalizePath(pathname);
  if (p.includes("..") || p.includes("\\") || p.includes("%2e") || p.includes("%2E")) return null;
  if (p === "/api/idx") return "/api/idx";
  if (p === "/homes") return AGENT_BASE;
  if (p === AGENT_BASE) return AGENT_BASE;
  if (p.startsWith(`${AGENT_BASE}/`)) {
    const rest = p.slice(AGENT_BASE.length + 1);
    if (!rest || rest.includes("/")) return null;
    try {
      const id = decodeURIComponent(rest);
      if (!isListingId(id)) return null;
      return `${AGENT_BASE}/${encodeURIComponent(id)}`;
    } catch {
      return null;
    }
  }
  const m = /^\/homes\/([^/]+)$/.exec(p);
  if (m) {
    try {
      const id = decodeURIComponent(m[1]);
      if (id === AGENT_SLUG) return AGENT_BASE;
      if (isListingId(id)) return `${AGENT_BASE}/${encodeURIComponent(id)}`;
    } catch {
      return null;
    }
  }
  return null;
}

function isListingId(id) {
  return typeof id === "string" && /^[A-Za-z0-9._-]{1,40}$/.test(id);
}

function isFeatureDisabledHtml(status, html) {
  if (status !== 404 && status !== 403) return false;
  const text = String(html || "");
  return /<title>Not found<\/title>/i.test(text) && /Page not found/i.test(text) && !/isn't available on this site/i.test(text);
}

function siteBar() {
  return `<div class="ws-bar" style="background:#16263d;color:#fff;font-family:Inter,system-ui,sans-serif">
  <div style="max-width:1180px;margin:0 auto;padding:10px 18px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
    <a href="/" style="color:#fff;text-decoration:none;font-family:Fraunces,Georgia,serif;font-size:18px;font-weight:600">with<span style="background:linear-gradient(180deg,#aeb8c4,#6c7785);-webkit-background-clip:text;background-clip:text;color:transparent">Soza</span></a>
    <nav style="display:flex;gap:16px;align-items:center;font-size:13px">
      <a href="/" style="color:#fff;text-decoration:none">Home</a>
      <a href="/#contact" style="color:#16263d;background:#fff;text-decoration:none;padding:6px 12px;border-radius:2px;font-weight:600">Get in Touch</a>
    </nav>
  </div>
</div>`;
}

function withSiteBar(html) {
  const text = String(html || "");
  if (/<body[^>]*>/i.test(text)) return text.replace(/<body[^>]*>/i, (open) => `${open}\n${siteBar()}`);
  return siteBar() + text;
}

function comingSoonHtml({ almost = false } = {}) {
  const title = almost ? "Home search is almost ready" : "Home search coming soon";
  const en = almost
    ? "The home search is being connected to the MLS. Please check back shortly, or call or text Miguel in the meantime."
    : "I'm adding a live search of homes for sale across Chicago and the suburbs. In the meantime, call or text me and I'll pull the current listings for you.";
  const es = almost
    ? "La b\u00fasqueda de casas se est\u00e1 conectando al MLS. Vuelva pronto, o ll\u00e1meme o m\u00e1ndeme un texto mientras tanto. Se habla espa\u00f1ol."
    : "Pronto podr\u00e1 buscar casas en venta en Chicago y los suburbios aqu\u00ed. Mientras tanto, ll\u00e1meme o m\u00e1ndeme un texto y le muestro lo que hay disponible. Se habla espa\u00f1ol.";
  const year = new Date().getFullYear();
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${title} | Miguel Soza</title>
<meta name="description" content="Live home search for Chicago and the suburbs is coming soon. Call or text Miguel Soza at (773) 954-4604. Se habla espa\u00f1ol.">
<meta name="robots" content="noindex">
<link rel="canonical" href="https://www.withsoza.com/homes">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,500;9..144,600&family=Inter:wght@400;500;600&display=swap" rel="stylesheet">
<style>
  :root{--navy:#16263d;--navy-deep:#0d1825;--white:#ffffff;--paper:#f4f6f9;--chrome-light:#c4ccd6;--chrome-dark:#6c7785;--ink:#1b1f26;--muted:#69727f;--line:#dde2e9}
  *{margin:0;padding:0;box-sizing:border-box}
  body{font-family:'Inter',sans-serif;color:var(--ink);background:var(--white);line-height:1.6;-webkit-font-smoothing:antialiased}
  h1,h2{font-family:'Fraunces',serif;font-weight:500;line-height:1.1;letter-spacing:-0.01em}
  a{color:inherit;text-decoration:none}
  .wrap{max-width:1140px;margin:0 auto;padding:0 28px}
  header{position:sticky;top:0;z-index:50;background:rgba(255,255,255,0.9);backdrop-filter:blur(10px);border-bottom:1px solid var(--line)}
  nav{display:flex;align-items:center;justify-content:space-between;height:72px}
  .brand{font-family:'Fraunces',serif;font-size:22px;font-weight:600;letter-spacing:-0.02em;color:var(--navy)}
  .brand span{background:linear-gradient(180deg,#aeb8c4,#6c7785);-webkit-background-clip:text;background-clip:text;color:transparent}
  .nav-links{display:flex;gap:34px;align-items:center}
  .nav-links a{font-size:14px;font-weight:500;color:var(--navy);transition:color .2s}
  .nav-links a:hover{color:var(--chrome-dark)}
  .nav-links a.current{color:var(--chrome-dark)}
  .nav-cta{background:var(--navy);color:var(--white)!important;padding:10px 20px;border-radius:2px;font-size:13px;letter-spacing:.02em}
  .nav-cta:hover{background:var(--navy-deep)}
  .menu-btn{display:none;background:none;border:none;font-size:24px;color:var(--navy);cursor:pointer}
  .page-hero{background:linear-gradient(165deg,var(--navy) 0%,var(--navy-deep) 100%);color:var(--white);padding:90px 0 96px;position:relative;overflow:hidden}
  .page-hero::after{content:"";position:absolute;right:-140px;top:-120px;width:540px;height:540px;background:radial-gradient(circle,rgba(174,184,196,0.18),transparent 70%)}
  .page-hero>.wrap{position:relative;z-index:1}
  .eyebrow{font-size:12px;letter-spacing:0.18em;text-transform:uppercase;color:var(--chrome-light);font-weight:600;margin-bottom:18px}
  .page-hero h1{font-size:clamp(38px,5.5vw,64px);color:var(--white);max-width:16ch}
  .page-hero h1 em{font-style:italic;background:linear-gradient(180deg,#f0f3f7 0%,#c4ccd6 50%,#8b96a4 100%);-webkit-background-clip:text;background-clip:text;color:transparent}
  .page-hero p{max-width:54ch;margin:24px 0 0;font-size:18px;color:#c3cad4}
  .page-hero p.es{margin-top:16px;font-size:16px}
  .hero-actions{display:flex;gap:16px;flex-wrap:wrap;margin-top:34px}
  .btn-primary{display:inline-block;background:linear-gradient(180deg,#dfe5ec,#aeb8c4);color:var(--navy-deep);padding:15px 30px;border-radius:2px;font-weight:600;font-size:15px;border:1px solid rgba(255,255,255,0.4)}
  .btn-ghost{display:inline-block;border:1px solid rgba(255,255,255,0.32);color:var(--white);padding:15px 30px;border-radius:2px;font-weight:500;font-size:15px}
  footer{background:var(--navy-deep);color:#aab3c0;padding:54px 0 30px;font-size:13.5px}
  .foot-top{display:flex;justify-content:space-between;flex-wrap:wrap;gap:30px;padding-bottom:30px;border-bottom:1px solid rgba(255,255,255,0.1)}
  .foot-brand{font-family:'Fraunces',serif;font-size:20px;color:var(--white)}
  .foot-brand span{background:linear-gradient(180deg,#aeb8c4,#6c7785);-webkit-background-clip:text;background-clip:text;color:transparent}
  .foot-links{display:flex;gap:26px;flex-wrap:wrap}
  .foot-links a:hover{color:var(--chrome-light)}
  .foot-legal{padding-top:24px;color:#7e889a;line-height:1.7;max-width:760px}
  .foot-legal .eh{display:inline-block;border:1px solid #7e889a;padding:2px 7px;font-size:10px;letter-spacing:.1em;margin-right:8px;vertical-align:middle}
  @media(max-width:880px){
    .nav-links{display:none}
    .menu-btn{display:block}
    .nav-links.show{display:flex;flex-direction:column;align-items:flex-end;position:absolute;right:28px;top:72px;background:var(--white);border:1px solid var(--line);padding:16px 20px;gap:16px;box-shadow:0 12px 30px rgba(22,38,61,0.12)}
  }
</style>
</head>
<body>
<header>
  <div class="wrap">
    <nav>
      <a href="/" class="brand">with<span>Soza</span></a>
      <div class="nav-links" id="navLinks">
        <a href="/#about">About</a>
        <a href="/homes" class="current">Search Homes</a>
        <a href="/buyers.html">Buying</a>
        <a href="/sellers.html">Selling</a>
        <a href="/investors.html">Investing</a>
        <a href="/#contact" class="nav-cta">Get in Touch</a>
      </div>
      <button class="menu-btn" type="button" aria-label="Open menu" onclick="document.getElementById('navLinks').classList.toggle('show')">&#9776;</button>
    </nav>
  </div>
</header>
<section class="page-hero">
  <div class="wrap">
    <p class="eyebrow">Chicago &amp; the suburbs &middot; MRED listings</p>
    <h1>${almost ? 'Home search is <em>almost ready.</em>' : 'Home search <em>coming soon.</em>'}</h1>
    <p>${en}</p>
    <p class="es">${es}</p>
    <div class="hero-actions">
      <a href="tel:+17739544604" class="btn-primary">Call or text (773) 954-4604</a>
      <a href="/#contact" class="btn-ghost">Send a message</a>
    </div>
  </div>
</section>
<footer>
  <div class="wrap">
    <div class="foot-top">
      <div class="foot-brand">with<span>Soza</span></div>
      <div class="foot-links">
        <a href="/#about">About</a>
        <a href="/homes">Search Homes</a>
        <a href="/#contact">Contact</a>
      </div>
    </div>
    <div class="foot-legal">
      <span class="eh">EHO</span>
      Miguel Soza, Licensed Illinois Real Estate Broker &mdash; Keller Williams ONEChicago, Chicago, IL. Equal Housing Opportunity.
      All information deemed reliable but not guaranteed.
      &copy; ${year} Buy or Sell with Soza. All rights reserved.
      <br><br>
      Illinois Real Estate Broker License #475.214599 &middot; (773) 954-4604 &middot; msozarealestate@gmail.com
    </div>
  </div>
</footer>
</body>
</html>`;
}

function headerValue(value) {
  return Array.isArray(value) ? value.join(",") : value;
}

function requestHeaders(req) {
  const out = {};
  const headers = req.headers || {};
  for (const [key, value] of Object.entries(headers)) {
    const name = String(key).toLowerCase();
    if (!value || HOP_BY_HOP.has(name) || name.startsWith("x-vercel-") || name === "x-invoke-path" || name === "x-invoke-query" || name === "x-invoke-output") continue;
    out[name] = headerValue(value);
  }
  const xff = headers["x-forwarded-for"];
  if (xff) out["x-forwarded-for"] = headerValue(xff);
  return out;
}

function readBody(req) {
  if (req.body != null) {
    if (Buffer.isBuffer(req.body)) return Promise.resolve(req.body);
    if (typeof req.body === "string") return Promise.resolve(req.body);
    if (typeof req.body === "object" && typeof req.body.pipe !== "function") {
      return Promise.resolve(JSON.stringify(req.body));
    }
  }
  if (typeof req.on !== "function") return Promise.resolve(undefined);
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function end(res, req, body) {
  const method = String((req && req.method) || "GET").toUpperCase();
  if (method === "HEAD") return res.end();
  res.end(body);
}

function sendHtml(res, status, html, extraHeaders, req) {
  const body = String(html);
  res.statusCode = status;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex");
  if (extraHeaders) {
    for (const [key, value] of Object.entries(extraHeaders)) res.setHeader(key, value);
  }
  end(res, req, body);
}

function sendJson(res, status, obj, req) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  end(res, req, JSON.stringify(obj));
}

async function proxyToCloseAssist(req, res, destPathAndSearch, deps) {
  const fetchFn = deps.fetch || fetch;
  const url = `${UPSTREAM_ORIGIN}${destPathAndSearch}`;
  const incomingMethod = String(req.method || "GET").toUpperCase();
  // Use GET upstream on HEAD so we can tell a feature-off 404 from a missing listing.
  const method = incomingMethod === "HEAD" ? "GET" : incomingMethod;
  const headers = requestHeaders(req);
  const init = { method, headers, redirect: "manual" };
  if (method !== "GET" && method !== "HEAD") {
    const body = await readBody(req);
    if (body && body.length) init.body = body;
  }

  let upstream;
  try {
    upstream = await fetchFn(url, init);
  } catch {
    if (destPathAndSearch.startsWith("/api/idx")) {
      sendJson(res, 502, { error: "Listings are unavailable right now.", code: "upstream_error" }, req);
      return;
    }
    sendHtml(res, 200, comingSoonHtml({ almost: true }), undefined, req);
    return;
  }

  const contentType = String(upstream.headers && upstream.headers.get && upstream.headers.get("content-type") || "").toLowerCase();
  const isHtml = contentType.includes("text/html");
  const isApi = destPathAndSearch.startsWith("/api/idx");
  let raw;
  if (typeof upstream.arrayBuffer === "function") raw = Buffer.from(await upstream.arrayBuffer());
  else if (typeof upstream.text === "function") raw = Buffer.from(await upstream.text());
  else raw = Buffer.from("");

  if (!isApi && isHtml) {
    const html = raw.toString("utf8");
    if (isFeatureDisabledHtml(upstream.status, html)) {
      sendHtml(res, 200, comingSoonHtml({ almost: true }), undefined, req);
      return;
    }
    raw = Buffer.from(withSiteBar(html), "utf8");
  }

  res.statusCode = upstream.status;
  const pass = ["content-type", "cache-control", "etag", "retry-after", "x-content-type-options", "last-modified", "vary", "expires"];
  if (upstream.headers && typeof upstream.headers.get === "function") {
    for (const name of pass) {
      const value = upstream.headers.get(name);
      if (value) res.setHeader(name, value);
    }
  }
  if (isHtml && !isApi) {
    // Site bar changes the body; don't reuse the upstream content-length or etag.
    res.removeHeader("etag");
    res.setHeader("Content-Type", "text/html; charset=utf-8");
  }
  end(res, req, raw);
}

async function handleHomesRequest(req, res, deps = {}) {
  const env = deps.env || process.env;
  const { pathname, search } = incomingPath(req);
  const enabled = flagOn(env);
  const isApi = pathname === "/api/idx";

  if (isApi) {
    if (!enabled) return sendJson(res, 404, { error: "Not found.", code: "not_found" }, req);
    return proxyToCloseAssist(req, res, `/api/idx${search}`, deps);
  }

  const mapped = mapUpstreamPath(pathname);
  if (!mapped) {
    sendHtml(res, 404, comingSoonHtml({ almost: false }), undefined, req);
    return;
  }

  if (!enabled) {
    sendHtml(res, 200, comingSoonHtml({ almost: false }), undefined, req);
    return;
  }

  return proxyToCloseAssist(req, res, `${mapped}${search}`, deps);
}

module.exports = {
  UPSTREAM_ORIGIN,
  AGENT_SLUG,
  AGENT_BASE,
  flagOn,
  incomingPath,
  mapUpstreamPath,
  isFeatureDisabledHtml,
  comingSoonHtml,
  withSiteBar,
  handleHomesRequest,
};
