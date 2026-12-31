"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const {
  flagOn,
  incomingPath,
  mapUpstreamPath,
  isFeatureDisabledHtml,
  comingSoonHtml,
  withSiteBar,
  handleHomesRequest,
  AGENT_BASE,
} = require("../lib/homes-proxy");

const FEATURE_OFF_404 = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Not found</title></head><body style="font-family:system-ui,sans-serif;padding:60px 20px;text-align:center;color:#444"><h1 style="font-size:22px">Page not found</h1></body></html>`;

const LISTING_MISSING_404 = `<!doctype html><html><head><title>Homes for sale — Miguel Soza, Keller Williams ONEChicago</title></head><body><div class="empty">This home isn't available on this site anymore. <a href="/homes/miguel-soza">See all homes</a></div></body></html>`;

function mockRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) { this.headers[String(k).toLowerCase()] = v; },
    removeHeader(k) { delete this.headers[String(k).toLowerCase()]; },
    end(b) { this.body = b == null ? "" : b; this.ended = true; },
  };
  return res;
}

function mockFetch(handler) {
  return async function fetchMock(url, init) {
    const result = await handler(String(url), init || {});
    const status = result.status == null ? 200 : result.status;
    const headers = new Headers(result.headers || { "content-type": result.type || "text/html; charset=utf-8" });
    const body = result.body == null ? "" : result.body;
    return {
      status,
      headers,
      arrayBuffer: async () => Buffer.from(body),
      text: async () => String(body),
    };
  };
}

describe("flagOn", () => {
  it("defaults off", () => {
    assert.equal(flagOn({}), false);
    assert.equal(flagOn({ IDX_SEARCH_ENABLED: "" }), false);
    assert.equal(flagOn({ IDX_SEARCH_ENABLED: "0" }), false);
    assert.equal(flagOn({ IDX_SEARCH_ENABLED: "no" }), false);
  });
  it("accepts 1/true/yes/on", () => {
    for (const v of ["1", "true", "TRUE", "yes", "on", " On "]) {
      assert.equal(flagOn({ IDX_SEARCH_ENABLED: v }), true, v);
    }
  });
});

describe("incomingPath", () => {
  it("reads the rewrite ws_path and leaves other query params", () => {
    const got = incomingPath({ url: "/api/homes-proxy?ws_path=/homes/miguel-soza/ABC123&min=100000" });
    assert.equal(got.pathname, "/homes/miguel-soza/ABC123");
    assert.equal(got.search, "?min=100000");
  });
  it("uses the request path directly in local dev", () => {
    const got = incomingPath({ url: "/homes?city=Woodstock" });
    assert.equal(got.pathname, "/homes");
    assert.equal(got.search, "?city=Woodstock");
  });
  it("rejects a protocol-relative or parent-path ws_path", () => {
    assert.equal(incomingPath({ url: "/api/homes-proxy?ws_path=//evil.example" }).pathname, "/api/homes-proxy");
    assert.equal(incomingPath({ url: "/api/homes-proxy?ws_path=/homes/../secret" }).pathname, "/api/homes-proxy");
  });
});

describe("mapUpstreamPath", () => {
  it("maps /homes and the agent path to the CloseAssist agent page", () => {
    assert.equal(mapUpstreamPath("/homes"), AGENT_BASE);
    assert.equal(mapUpstreamPath("/homes/"), AGENT_BASE);
    assert.equal(mapUpstreamPath("/homes/miguel-soza"), AGENT_BASE);
  });
  it("maps a listing under the agent slug or under /homes", () => {
    assert.equal(mapUpstreamPath("/homes/miguel-soza/MRED123"), "/homes/miguel-soza/MRED123");
    assert.equal(mapUpstreamPath("/homes/MRED123"), "/homes/miguel-soza/MRED123");
  });
  it("maps the API path and rejects anything else", () => {
    assert.equal(mapUpstreamPath("/api/idx"), "/api/idx");
    assert.equal(mapUpstreamPath("/api/crm"), null);
    assert.equal(mapUpstreamPath("/homes/miguel-soza/a/b"), null);
    assert.equal(mapUpstreamPath("/homes/not a listing!"), null);
    assert.equal(mapUpstreamPath("/about"), null);
  });
});

describe("isFeatureDisabledHtml", () => {
  it("detects CloseAssist's short feature-off 404, not a missing listing", () => {
    assert.equal(isFeatureDisabledHtml(404, FEATURE_OFF_404), true);
    assert.equal(isFeatureDisabledHtml(404, LISTING_MISSING_404), false);
    assert.equal(isFeatureDisabledHtml(200, FEATURE_OFF_404), false);
  });
});

describe("comingSoonHtml and withSiteBar", () => {
  it("is on-brand, bilingual, and noindexed", () => {
    const html = comingSoonHtml({ almost: false });
    assert.match(html, /Home search coming soon/);
    assert.match(html, /Se habla espa/);
    assert.match(html, /Search Homes/);
    assert.match(html, /noindex/);
    assert.match(html, /\(773\) 954-4604/);
    const almost = comingSoonHtml({ almost: true });
    assert.match(almost, /almost ready/);
  });
  it("injects a withSoza bar after <body>", () => {
    const out = withSiteBar("<html><body><h1>IDX</h1></body></html>");
    assert.match(out, /<body>\s*<div class="ws-bar"/);
    assert.match(out, /Get in Touch/);
    assert.match(out, /<h1>IDX<\/h1>/);
  });
});

describe("handleHomesRequest", () => {
  it("serves coming soon when the flag is off", async () => {
    const res = mockRes();
    await handleHomesRequest({ url: "/homes", method: "GET", headers: {} }, res, { env: {} });
    assert.equal(res.statusCode, 200);
    assert.match(String(res.body), /Home search coming soon/);
    assert.equal(res.headers["x-robots-tag"], "noindex");
  });

  it("returns JSON 404 for /api/idx when the flag is off", async () => {
    const res = mockRes();
    await handleHomesRequest({ url: "/api/idx?agent=miguel-soza", method: "GET", headers: {} }, res, { env: {} });
    assert.equal(res.statusCode, 404);
    assert.deepEqual(JSON.parse(String(res.body)), { error: "Not found.", code: "not_found" });
  });

  it("replaces CloseAssist's feature-off 404 with a coming soon page when the flag is on", async () => {
    const res = mockRes();
    const fetchFn = mockFetch(async (url) => {
      assert.equal(url, "https://closeassist.app/homes/miguel-soza");
      return { status: 404, body: FEATURE_OFF_404 };
    });
    await handleHomesRequest({ url: "/homes", method: "GET", headers: {} }, res, {
      env: { IDX_SEARCH_ENABLED: "1" },
      fetch: fetchFn,
    });
    assert.equal(res.statusCode, 200);
    assert.match(String(res.body), /almost ready/);
    assert.doesNotMatch(String(res.body), /<title>Not found<\/title>/);
  });

  it("proxies a live search page and prepends the withSoza bar", async () => {
    const res = mockRes();
    const fetchFn = mockFetch(async (url) => {
      assert.equal(url, "https://closeassist.app/homes/miguel-soza?min=200000");
      return { status: 200, body: "<!doctype html><html><body><h1>Homes for sale</h1></body></html>" };
    });
    await handleHomesRequest({ url: "/homes?min=200000", method: "GET", headers: {} }, res, {
      env: { IDX_SEARCH_ENABLED: "true" },
      fetch: fetchFn,
    });
    assert.equal(res.statusCode, 200);
    assert.match(String(res.body), /ws-bar/);
    assert.match(String(res.body), /Homes for sale/);
  });

  it("passes through a missing-listing 404 from CloseAssist", async () => {
    const res = mockRes();
    const fetchFn = mockFetch(async (url) => {
      assert.equal(url, "https://closeassist.app/homes/miguel-soza/MISSING1");
      return { status: 404, body: LISTING_MISSING_404 };
    });
    await handleHomesRequest({ url: "/homes/miguel-soza/MISSING1", method: "GET", headers: {} }, res, {
      env: { IDX_SEARCH_ENABLED: "1" },
      fetch: fetchFn,
    });
    assert.equal(res.statusCode, 404);
    assert.match(String(res.body), /isn't available on this site/);
    assert.match(String(res.body), /ws-bar/);
  });

  it("forwards lead POSTs to /api/idx", async () => {
    const res = mockRes();
    let posted;
    const fetchFn = mockFetch(async (url, init) => {
      posted = { url, init };
      return { status: 200, type: "application/json", body: JSON.stringify({ ok: true }) };
    });
    await handleHomesRequest({
      url: "/api/idx",
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "ask", agent: "miguel-soza", listing: "X1", name: "Ada" }),
    }, res, { env: { IDX_SEARCH_ENABLED: "1" }, fetch: fetchFn });
    assert.equal(res.statusCode, 200);
    assert.equal(posted.url, "https://closeassist.app/api/idx");
    assert.equal(posted.init.method, "POST");
    assert.match(String(posted.init.body), /"action":"ask"/);
    assert.deepEqual(JSON.parse(String(res.body)), { ok: true });
  });

  it("does not forward cookies or authorization to CloseAssist", async () => {
    const res = mockRes();
    let posted;
    const fetchFn = mockFetch(async (url, init) => {
      posted = init;
      return { status: 200, type: "application/json", body: "{}" };
    });
    await handleHomesRequest({
      url: "/api/idx",
      method: "GET",
      headers: { cookie: "session=secret", authorization: "Bearer secret", accept: "application/json" },
    }, res, { env: { IDX_SEARCH_ENABLED: "1" }, fetch: fetchFn });
    assert.equal(posted.headers.cookie, undefined);
    assert.equal(posted.headers.authorization, undefined);
    assert.equal(posted.headers.accept, "application/json");
  });

  it("HEAD on /homes is 200 coming soon when CloseAssist's feature is off", async () => {
    const res = mockRes();
    const fetchFn = mockFetch(async (url, init) => {
      assert.equal(url, "https://closeassist.app/homes/miguel-soza");
      assert.equal(init.method, "GET");
      return { status: 404, body: FEATURE_OFF_404 };
    });
    await handleHomesRequest({ url: "/homes", method: "HEAD", headers: {} }, res, {
      env: { IDX_SEARCH_ENABLED: "1" },
      fetch: fetchFn,
    });
    assert.equal(res.statusCode, 200);
    assert.equal(String(res.body || ""), "");
    assert.equal(res.headers["x-robots-tag"], "noindex");
  });
});
