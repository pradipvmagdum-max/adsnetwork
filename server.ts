import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import express from 'express';
import type { Request, Response } from 'express';
import { HttpProxyAgent } from 'http-proxy-agent';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { SocksProxyAgent } from 'socks-proxy-agent';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MAX_REDIRECTS = 10;
const FETCH_TIMEOUT_MS = 15_000;
const MAX_HTML_BYTES = 2_000_000;

const BROWSER_PROFILES: Record<
  string,
  {
    ua: string;
    secChUa: string;
    secChUaMobile: string;
    secChUaPlatform: string;
  }
> = {
  'Chromium Mobile 134': {
    ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Mobile Safari/537.36',
    secChUa: '"Chromium";v="134", "Not:A-Brand";v="24", "Google Chrome";v="134"',
    secChUaMobile: '?1',
    secChUaPlatform: '"Android"',
  },
  'Android WebView 134': {
    ua: 'Mozilla/5.0 (Linux; Android 14; SM-S928B; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/134.0.0.0 Mobile Safari/537.36',
    secChUa: '"Chromium";v="134", "Not:A-Brand";v="24", "Android WebView";v="134"',
    secChUaMobile: '?1',
    secChUaPlatform: '"Android"',
  },
  'Desktop Linux Chrome': {
    ua: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
    secChUa: '"Chromium";v="134", "Not:A-Brand";v="24", "Google Chrome";v="134"',
    secChUaMobile: '?0',
    secChUaPlatform: '"Linux"',
  },
};

interface ProxyRequestConfig {
  protocol: 'http' | 'https' | 'socks5';
  host: string;
  port: number;
  username?: string;
  password?: string;
}

type AllowedGeoCountry = 'US' | 'DE' | 'CA';
const ALLOWED_GEO_LIST: readonly AllowedGeoCountry[] = ['US', 'DE', 'CA'];
const ALLOWED_GEO_SET = new Set<string>(ALLOWED_GEO_LIST);
const GEO_COUNTRY_NAMES: Record<AllowedGeoCountry, string> = {
  US: 'USA',
  DE: 'Germany',
  CA: 'Canada',
};

interface GeoLookupResult {
  countryCode: string;
  countryName: string;
  isp: string;
}

const geoCache = new Map<string, { data: GeoLookupResult; expiresAt: number }>();
const sessionProxyByToken = new Map<string, { proxy: ProxyRequestConfig; expiresAt: number }>();

function rememberSessionProxy(token: string, proxy: ProxyRequestConfig) {
  const now = Date.now();
  if (sessionProxyByToken.size > 200) {
    for (const [k, v] of sessionProxyByToken.entries()) {
      if (v.expiresAt <= now) sessionProxyByToken.delete(k);
    }
    if (sessionProxyByToken.size > 200) {
      const oldestKey = sessionProxyByToken.keys().next().value;
      if (oldestKey) sessionProxyByToken.delete(oldestKey);
    }
  }
  sessionProxyByToken.set(token, { proxy, expiresAt: now + 30 * 60 * 1000 });
}

function getSessionProxy(token: string): ProxyRequestConfig | null {
  const entry = sessionProxyByToken.get(token);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    sessionProxyByToken.delete(token);
    return null;
  }
  return entry.proxy;
}

function isAllowedGeoCountry(code: string): code is AllowedGeoCountry {
  return ALLOWED_GEO_SET.has(code.toUpperCase());
}

async function lookupIpGeo(ip: string): Promise<GeoLookupResult | null> {
  const cleanIp = ip.trim();
  if (!cleanIp || net.isIP(cleanIp) === 0) return null;

  const now = Date.now();
  const cached = geoCache.get(cleanIp);
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }

  const headers = {
    'User-Agent': BROWSER_PROFILES['Desktop Linux Chrome'].ua,
    Accept: 'application/json',
  };

  try {
    const r = await performNodeRequest(
      new URL(
        `http://ip-api.com/json/${encodeURIComponent(cleanIp)}?fields=status,countryCode,country,isp,query`
      ),
      headers,
      null,
      3000
    );
    if (r.status === 200) {
      const parsed = JSON.parse(r.body.toString('utf8')) as {
        status?: string;
        countryCode?: string;
        country?: string;
        isp?: string;
      };
      if (parsed.status === 'success' && typeof parsed.countryCode === 'string') {
        const data: GeoLookupResult = {
          countryCode: parsed.countryCode.toUpperCase(),
          countryName: parsed.country || parsed.countryCode.toUpperCase(),
          isp: parsed.isp || '',
        };
        geoCache.set(cleanIp, { data, expiresAt: now + 15 * 60 * 1000 });
        return data;
      }
    }
  } catch {
    // Fall through to secondary GeoIP provider
  }

  try {
    const r2 = await performNodeRequest(
      new URL(`https://ipwho.is/${encodeURIComponent(cleanIp)}`),
      headers,
      null,
      3200
    );
    if (r2.status === 200) {
      const parsed = JSON.parse(r2.body.toString('utf8')) as {
        success?: boolean;
        country_code?: string;
        country?: string;
        connection?: { isp?: string };
      };
      if (parsed.success && typeof parsed.country_code === 'string') {
        const data: GeoLookupResult = {
          countryCode: parsed.country_code.toUpperCase(),
          countryName: parsed.country || parsed.country_code.toUpperCase(),
          isp: parsed.connection?.isp || '',
        };
        geoCache.set(cleanIp, { data, expiresAt: now + 15 * 60 * 1000 });
        return data;
      }
    }
  } catch {
    // Unable to resolve GeoIP
  }

  return null;
}

function isPrivateOrRestrictedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }

  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true;
    if (
      lower.startsWith('fe8') ||
      lower.startsWith('fe9') ||
      lower.startsWith('fea') ||
      lower.startsWith('feb')
    ) {
      return true;
    }
    if (lower.startsWith('::ffff:')) {
      const mapped = lower.slice(7);
      if (net.isIPv4(mapped)) return isPrivateOrRestrictedIp(mapped);
    }
    return false;
  }

  return true;
}

async function assertPublicHost(rawHost: string): Promise<string> {
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host.length > 253) {
    throw new Error('Invalid host name.');
  }
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error('Local and internal network addresses are blocked.');
  }

  if (net.isIP(host)) {
    if (isPrivateOrRestrictedIp(host)) {
      throw new Error('Private or loopback IP addresses are blocked.');
    }
    return host;
  }

  const records = await dns.lookup(host, { all: true });
  if (!records || records.length === 0) {
    throw new Error(`Could not resolve host "${host}".`);
  }
  for (const record of records) {
    if (isPrivateOrRestrictedIp(record.address)) {
      throw new Error('Target domain resolves to a restricted network address.');
    }
  }

  return host;
}

async function assertPublicHttpUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format. Include http:// or https://.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are supported.');
  }

  await assertPublicHost(parsed.hostname);
  return parsed;
}

async function parseAndValidateProxy(raw: unknown): Promise<ProxyRequestConfig | null> {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const protocol = obj.protocol;
  const host = typeof obj.host === 'string' ? obj.host.trim() : '';
  const port = Number(obj.port);

  if (!host) return null;
  if (protocol !== 'http' && protocol !== 'https' && protocol !== 'socks5') {
    throw new Error('Proxy protocol must be http, https, or socks5.');
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Proxy port must be between 1 and 65535.');
  }

  await assertPublicHost(host);

  const username = typeof obj.username === 'string' && obj.username.length <= 256 ? obj.username : undefined;
  const password = typeof obj.password === 'string' && obj.password.length <= 256 ? obj.password : undefined;

  return {
    protocol,
    host,
    port,
    username,
    password,
  };
}

function buildProxyAgent(proxy: ProxyRequestConfig, targetProtocol: string): http.Agent {
  const authPart =
    proxy.username !== undefined && proxy.username.length > 0
      ? `${encodeURIComponent(proxy.username)}:${encodeURIComponent(proxy.password ?? '')}@`
      : '';
  const formattedHost = net.isIPv6(proxy.host) ? `[${proxy.host}]` : proxy.host;
  const proxyUrl = `${proxy.protocol}://${authPart}${formattedHost}:${proxy.port}`;

  if (proxy.protocol === 'socks5') {
    return new SocksProxyAgent(proxyUrl);
  }
  if (targetProtocol === 'https:') {
    return new HttpsProxyAgent(proxyUrl);
  }
  return new HttpProxyAgent(proxyUrl);
}

function performNodeRequest(
  targetUrl: URL,
  headers: Record<string, string>,
  proxy: ProxyRequestConfig | null,
  timeoutMs: number = FETCH_TIMEOUT_MS
): Promise<{
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}> {
  return new Promise((resolve, reject) => {
    const isHttps = targetUrl.protocol === 'https:';
    const transport = isHttps ? https : http;
    const agent = proxy ? buildProxyAgent(proxy, targetUrl.protocol) : undefined;
    let settled = false;

    const doneResolve = (val: {
      status: number;
      headers: http.IncomingHttpHeaders;
      body: Buffer;
    }) => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimer);
      resolve(val);
    };

    const doneReject = (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimer);
      reject(err);
    };

    const req = transport.request(
      {
        protocol: targetUrl.protocol,
        hostname: targetUrl.hostname,
        port: targetUrl.port ? Number(targetUrl.port) : isHttps ? 443 : 80,
        path: `${targetUrl.pathname}${targetUrl.search}`,
        method: 'GET',
        headers,
        agent,
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let received = 0;

        res.on('data', (chunk: Buffer) => {
          received += chunk.byteLength;
          if (received <= MAX_HTML_BYTES) {
            chunks.push(chunk);
          } else {
            const remaining = Math.max(0, MAX_HTML_BYTES - (received - chunk.byteLength));
            if (remaining > 0) chunks.push(chunk.subarray(0, remaining));
            res.destroy();
          }
        });

        res.on('end', () => {
          const rawBuffer = Buffer.concat(chunks);
          const encHeader = res.headers['content-encoding'];
          const encoding = (Array.isArray(encHeader) ? encHeader[0] : encHeader || '')
            .toLowerCase()
            .trim();

          const finish = (bodyBuf: Buffer) => {
            doneResolve({
              status: res.statusCode ?? 200,
              headers: res.headers,
              body: bodyBuf,
            });
          };

          if (encoding === 'gzip' || encoding === 'x-gzip') {
            zlib.gunzip(rawBuffer, (err, decoded) => finish(err ? rawBuffer : decoded));
          } else if (encoding === 'br') {
            zlib.brotliDecompress(rawBuffer, (err, decoded) => finish(err ? rawBuffer : decoded));
          } else if (encoding === 'deflate') {
            zlib.inflate(rawBuffer, (err, decoded) => finish(err ? rawBuffer : decoded));
          } else {
            finish(rawBuffer);
          }
        });

        res.on('close', () => {
          if (received > MAX_HTML_BYTES) {
            doneResolve({
              status: res.statusCode ?? 200,
              headers: res.headers,
              body: Buffer.concat(chunks),
            });
          }
        });

        res.on('error', (err) => doneReject(err));
      }
    );

    const hardTimer = setTimeout(() => {
      req.destroy(new Error('Request timed out while connecting through tunnel.'));
      if (agent && 'destroy' in agent && typeof agent.destroy === 'function') {
        try {
          agent.destroy();
        } catch {
          // ignore cleanup error
        }
      }
      doneReject(new Error('Request timed out while connecting through tunnel.'));
    }, timeoutMs + 400);

    req.on('timeout', () => {
      req.destroy(new Error('Request timed out while connecting through tunnel.'));
    });

    req.on('error', (err) => {
      if (agent && 'destroy' in agent && typeof agent.destroy === 'function') {
        try {
          agent.destroy();
        } catch {
          // ignore cleanup error
        }
      }
      const msg = err.message || 'Network error';
      if (msg.includes('407')) {
        doneReject(new Error('Proxy authentication failed (HTTP 407). Verify username and password.'));
      } else if (
        msg.includes('ECONNREFUSED') ||
        msg.includes('ENOTFOUND') ||
        msg.includes('ECONNRESET') ||
        msg.includes('Socket closed')
      ) {
        doneReject(new Error(`Proxy tunnel dropped (${msg}) — ERR_INTERNET_DISCONNECTED.`));
      } else {
        doneReject(err);
      }
    });

    req.end();
  });
}

async function fetchWithSafeRedirects(
  initialUrl: string,
  profileKey: string,
  proxy: ProxyRequestConfig | null,
  timeoutMs = 7000
): Promise<{
  finalUrl: string;
  status: number;
  contentType: string;
  bodyText: string;
  redirectHops: number;
  frameBlocked: boolean;
}> {
  const profile = BROWSER_PROFILES[profileKey] || BROWSER_PROFILES['Chromium Mobile 134'];
  let currentUrl = initialUrl;
  let previousReferer: string | null = null;
  const cookieJar = new Map<string, Map<string, string>>();

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const validated = await assertPublicHttpUrl(currentUrl);
    const hostCookies = cookieJar.get(validated.hostname);
    const cookieHeader =
      hostCookies && hostCookies.size > 0
        ? Array.from(hostCookies.entries())
            .map(([k, v]) => `${k}=${v}`)
            .join('; ')
        : undefined;

    const reqHeaders: Record<string, string> = {
      'User-Agent': profile.ua,
      'Sec-Ch-Ua': profile.secChUa,
      'Sec-Ch-Ua-Mobile': profile.secChUaMobile,
      'Sec-Ch-Ua-Platform': profile.secChUaPlatform,
      Accept:
        'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      'Accept-Encoding': 'gzip, deflate, br',
      'Upgrade-Insecure-Requests': '1',
      'Sec-Fetch-Dest': 'document',
      'Sec-Fetch-Mode': 'navigate',
      'Sec-Fetch-Site': previousReferer ? 'cross-site' : 'none',
      'Sec-Fetch-User': '?1',
    };

    if (previousReferer) {
      reqHeaders.Referer = previousReferer;
    }
    if (cookieHeader) {
      reqHeaders.Cookie = cookieHeader;
    }

    const resp = await performNodeRequest(validated, reqHeaders, proxy, timeoutMs);

    // Store Set-Cookie values per host for redirect chain continuity
    const setCookies = resp.headers['set-cookie'];
    if (Array.isArray(setCookies) && setCookies.length > 0) {
      let jar = cookieJar.get(validated.hostname);
      if (!jar) {
        jar = new Map<string, string>();
        cookieJar.set(validated.hostname, jar);
      }
      for (const rawCookie of setCookies) {
        const pair = rawCookie.split(';')[0];
        const eqIdx = pair.indexOf('=');
        if (eqIdx > 0) {
          jar.set(pair.slice(0, eqIdx).trim(), pair.slice(eqIdx + 1).trim());
        }
      }
    }

    if (resp.status >= 300 && resp.status < 400) {
      const locHeader = resp.headers.location;
      const loc = Array.isArray(locHeader) ? locHeader[0] : locHeader;
      if (!loc) {
        throw new Error('Redirect response missing Location header.');
      }
      previousReferer = validated.toString();
      currentUrl = new URL(loc, validated.toString()).toString();
      continue;
    }

    const ctHeader = resp.headers['content-type'];
    const contentType = Array.isArray(ctHeader) ? ctHeader[0] : ctHeader || 'text/html';
    const xfoHeader = resp.headers['x-frame-options'];
    const xfo = (Array.isArray(xfoHeader) ? xfoHeader.join(' ') : xfoHeader || '').toLowerCase();
    const cspHeader = resp.headers['content-security-policy'];
    const csp = (Array.isArray(cspHeader) ? cspHeader.join('; ') : cspHeader || '').toLowerCase();
    const frameBlocked =
      xfo.includes('deny') ||
      xfo.includes('sameorigin') ||
      /frame-ancestors\s+(?:'none'|'self'|[^;]+)/i.test(csp);

    return {
      finalUrl: validated.toString(),
      status: resp.status,
      contentType,
      bodyText: resp.body.toString('utf8'),
      redirectHops: hop,
      frameBlocked,
    };
  }

  throw new Error('Too many redirects while loading URL.');
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildBridgeScript(token: string, canonicalUrl: string): string {
  const safeToken = JSON.stringify(token).replace(/<\//g, '<\\/');
  const safeUrl = JSON.stringify(canonicalUrl).replace(/<\//g, '<\\/');

  return `
<script data-autopilot-bridge="1">
(function() {
  var TOKEN = ${safeToken};
  var CANONICAL = ${safeUrl};

  function post(type, payload) {
    try {
      window.parent.postMessage({ source: 'autopilot-bridge', token: TOKEN, type: type, payload: payload || {} }, '*');
    } catch (e) {}
  }

  function isVisible(el) {
    if (!el || !el.getBoundingClientRect) return false;
    var rect = el.getBoundingClientRect();
    if (rect.width < 4 || rect.height < 4) return false;
    var style = window.getComputedStyle(el);
    return style && style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
  }

  function isUsableTarget(el) {
    if (!isVisible(el)) return false;
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
    var text = ((el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || '') + '').trim().toLowerCase();
    if (text === 'leave site' || text === 'exit site' || text === 'skip to content') return false;
    var anchor = el.tagName === 'A' ? el : (el.closest ? el.closest('a[href]') : null);
    if (anchor) {
      var href = (anchor.getAttribute('href') || '').trim();
      if (!href || href === '#' || href.charAt(0) === '#' || /^javascript:/i.test(href) || /^about:/i.test(href) || /^mailto:/i.test(href) || /^tel:/i.test(href)) {
        return false;
      }
    }
    return true;
  }

  function findClickableTargets(customSelector) {
    var list = [];
    if (customSelector && customSelector.trim()) {
      try {
        list = Array.prototype.slice.call(document.querySelectorAll(customSelector)).filter(isUsableTarget);
      } catch (e) {}
    }
    if (list.length === 0) {
      list = Array.prototype.slice.call(
        document.querySelectorAll('a[href], button, input[type="submit"], input[type="button"], [role="button"], [role="link"], [onclick], summary')
      ).filter(isUsableTarget);
    }
    // Prefer real clickable links and visible viewport controls first
    list.sort(function(a, b) {
      var aRect = a.getBoundingClientRect();
      var bRect = b.getBoundingClientRect();
      var aInView = aRect.top >= 0 && aRect.top < window.innerHeight ? 0 : 1;
      var bInView = bRect.top >= 0 && bRect.top < window.innerHeight ? 0 : 1;
      if (aInView !== bInView) return aInView - bInView;
      var aIsLink = a.tagName === 'A' ? 0 : 1;
      var bIsLink = b.tagName === 'A' ? 0 : 1;
      return aIsLink - bIsLink;
    });
    return list;
  }

  function resolveNavigableHref(el) {
    if (!el) return null;
    var anchor = el.tagName === 'A' ? el : (el.closest ? el.closest('a[href]') : null);
    var raw = anchor ? anchor.getAttribute('href') : (el.getAttribute ? (el.getAttribute('data-href') || el.getAttribute('href')) : null);
    if (!raw) return null;
    raw = raw.trim();
    if (!raw || raw.charAt(0) === '#' || /^javascript:/i.test(raw) || /^about:/i.test(raw) || /^mailto:/i.test(raw) || /^tel:/i.test(raw)) {
      return null;
    }
    try {
      var resolved = new URL(raw, CANONICAL).toString();
      if (resolved.indexOf('http://') === 0 || resolved.indexOf('https://') === 0) {
        return resolved;
      }
    } catch (e) {}
    return null;
  }

  function highlightElement(el) {
    var old = document.getElementById('__ap_highlight_ring');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    if (!el || !el.getBoundingClientRect) return;
    var rect = el.getBoundingClientRect();
    var ring = document.createElement('div');
    ring.id = '__ap_highlight_ring';
    ring.style.position = 'fixed';
    ring.style.left = Math.max(0, rect.left - 4) + 'px';
    ring.style.top = Math.max(0, rect.top - 4) + 'px';
    ring.style.width = (rect.width + 8) + 'px';
    ring.style.height = (rect.height + 8) + 'px';
    ring.style.border = '2px solid #1D4ED8';
    ring.style.background = 'rgba(29, 78, 216, 0.14)';
    ring.style.borderRadius = '6px';
    ring.style.zIndex = '2147483647';
    ring.style.pointerEvents = 'none';
    ring.style.boxSizing = 'border-box';
    document.body.appendChild(ring);
    window.setTimeout(function() {
      if (ring && ring.parentNode) ring.parentNode.removeChild(ring);
    }, 1100);
  }

  var suppressNextAutoNav = false;

  document.addEventListener('click', function(ev) {
    var clickable = ev.target && ev.target.closest ? ev.target.closest('a[href], [data-href], [role="link"]') : null;
    if (!clickable) return;
    var nextUrl = resolveNavigableHref(clickable);
    if (!nextUrl) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (suppressNextAutoNav) {
      suppressNextAutoNav = false;
      return;
    }
    post('NAVIGATE', { url: nextUrl });
  }, true);

  document.addEventListener('submit', function(ev) {
    var form = ev.target && ev.target.tagName === 'FORM' ? ev.target : null;
    if (!form) return;
    var method = (form.getAttribute('method') || 'get').toLowerCase();
    var rawAction = form.getAttribute('action') || CANONICAL;
    ev.preventDefault();
    if (method === 'get') {
      try {
        var target = new URL(rawAction, CANONICAL);
        var fd = new FormData(form);
        fd.forEach(function(value, key) {
          if (typeof value === 'string') target.searchParams.set(key, value);
        });
        if (target.protocol === 'http:' || target.protocol === 'https:') {
          post('NAVIGATE', { url: target.toString() });
        }
      } catch (e) {}
    }
  }, true);

  var clickCursor = 0;

  function triggerRealClick(el, allowLinkNav) {
    try {
      var rect = el.getBoundingClientRect();
      var cx = Math.round(rect.left + rect.width / 2);
      var cy = Math.round(rect.top + rect.height / 2);
      var opts = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, button: 0 };
      if (typeof PointerEvent !== 'undefined') {
        el.dispatchEvent(new PointerEvent('pointerdown', opts));
      }
      el.dispatchEvent(new MouseEvent('mousedown', opts));
      if (typeof PointerEvent !== 'undefined') {
        el.dispatchEvent(new PointerEvent('pointerup', opts));
      }
      el.dispatchEvent(new MouseEvent('mouseup', opts));
      if (!allowLinkNav && resolveNavigableHref(el)) {
        suppressNextAutoNav = true;
      }
      if (typeof el.click === 'function') {
        el.click();
      } else {
        el.dispatchEvent(new MouseEvent('click', opts));
      }
      suppressNextAutoNav = false;
    } catch (e) {
      suppressNextAutoNav = false;
    }
  }

  window.addEventListener('message', function(ev) {
    var msg = ev.data;
    if (!msg || msg.source !== 'autopilot-host' || msg.token !== TOKEN) return;

    if (msg.type === 'SCROLL_STEP') {
      var scroller = document.scrollingElement || document.documentElement || document.body;
      var stepPx = Math.max(220, Math.round(window.innerHeight * 0.55));
      var currentY = scroller.scrollTop || window.scrollY || 0;
      var maxScroll = Math.max(1, (scroller.scrollHeight || document.body.scrollHeight || 0) - window.innerHeight);
      var nextY = currentY + stepPx;
      if (currentY >= maxScroll - 12) nextY = 0;
      try {
        window.scrollTo({ top: nextY, behavior: 'smooth' });
        scroller.scrollTop = nextY;
      } catch (e) {
        window.scrollTo(0, nextY);
      }
      var pct = Math.min(100, Math.round((Math.min(nextY, maxScroll) / maxScroll) * 100));
      post('SCROLL_RESULT', { scrollPercent: pct });
    }

    if (msg.type === 'SMART_CLICK') {
      var selector = (msg.payload && msg.payload.selector) || '';
      var followLinks = msg.payload && msg.payload.followLinks !== false;
      var targets = findClickableTargets(selector);
      if (targets.length === 0) {
        post('CLICK_RESULT', { matched: false, label: 'No clickable element matched' });
        return;
      }
      var picked = targets[clickCursor % targets.length];
      clickCursor += 1;
      try {
        picked.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } catch (e) {}
      highlightElement(picked);
      var label = (picked.innerText || picked.getAttribute('aria-label') || picked.getAttribute('title') || picked.getAttribute('value') || picked.tagName).trim().slice(0, 64);
      var resolvedHref = resolveNavigableHref(picked);
      // Dispatch real DOM click events so buttons, modals, age gates, and clickable links actually respond
      triggerRealClick(picked, false);
      post('CLICK_RESULT', {
        matched: true,
        tag: picked.tagName.toLowerCase(),
        label: label || picked.tagName.toLowerCase(),
        totalTargets: targets.length,
        href: followLinks ? resolvedHref : null
      });
    }

    if (msg.type === 'RUN_CUSTOM_JS') {
      var code = (msg.payload && msg.payload.code) || '';
      var scriptName = (msg.payload && msg.payload.name) || 'Custom JS';
      try {
        var targets = findClickableTargets('');
        var ctx = {
          url: CANONICAL,
          title: document.title || CANONICAL,
          targetCount: targets.length,
          linkCount: document.querySelectorAll('a[href]').length
        };
        var fn = new Function('context', '"use strict";\\n' + code);
        var res = fn(ctx);
        var serialized = res === undefined ? 'undefined' : JSON.stringify(res);
        post('JS_RESULT', { ok: true, name: scriptName, output: serialized });
      } catch (err) {
        post('JS_RESULT', { ok: false, name: scriptName, output: String(err && err.message ? err.message : err) });
      }
    }
  });

  window.addEventListener('load', function() {
    if (document.documentElement) {
      var htmlStyle = window.getComputedStyle(document.documentElement);
      if (htmlStyle && htmlStyle.overflowY === 'hidden') {
        document.documentElement.style.overflowY = 'auto';
      }
    }
    if (document.body) {
      var bodyStyle = window.getComputedStyle(document.body);
      if (bodyStyle && bodyStyle.overflowY === 'hidden') {
        document.body.style.overflowY = 'auto';
      }
    }
    var targets = findClickableTargets('');
    post('READY', {
      title: document.title || CANONICAL,
      targetCount: targets.length,
      url: CANONICAL
    });
  });
})();
</script>`;
}

function injectIntoHtml(
  html: string,
  canonicalUrl: string,
  token: string,
  relayOrigin: string
): {
  wrappedHtml: string;
  pageTitle: string;
} {
  const targetProto = canonicalUrl.startsWith('http://') ? 'http:' : 'https:';
  const safeToken = JSON.stringify(token).replace(/<\//g, '<\\/');
  const safeCanonical = JSON.stringify(canonicalUrl).replace(/<\//g, '<\\/');
  const safeRelayBase = JSON.stringify(
    `${relayOrigin}/api/browser/relay?token=${encodeURIComponent(token)}&url=`
  ).replace(/<\//g, '<\\/');

  // Strip blocking meta headers, meta refresh, crossorigin/integrity attributes (which fail under opaque srcDoc origin), and fix protocol-relative URLs
  const cleaned = html
    .replace(/<meta[^>]*http-equiv=["']?content-security-policy["']?[^>]*>/gi, '')
    .replace(/<meta[^>]*http-equiv=["']?x-frame-options["']?[^>]*>/gi, '')
    .replace(/<meta[^>]*http-equiv=["']?refresh["']?[^>]*>/gi, '')
    .replace(/<base[^>]*>/gi, '')
    .replace(/\s+crossorigin(?:=["'][^"']*["'])?/gi, '')
    .replace(/\s+integrity=["'][^"']*["']/gi, '')
    .replace(/(src|href)=["']\/\/([^"']+)["']/gi, `$1="${targetProto}//$2"`)
    .replace(/url\(\s*["']?\/\/([^)"']+)["']?\s*\)/gi, `url("${targetProto}//$1")`);

  const titleMatch = cleaned.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const pageTitle = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim().slice(0, 80) : '';

  const headCompatShim = `<script data-autopilot-shim="1">(function(){
    var CANONICAL = ${safeCanonical};
    var TOKEN = ${safeToken};
    var RELAY_BASE = ${safeRelayBase};
    var canonicalOrigin = '';
    try { canonicalOrigin = new URL(CANONICAL).origin; } catch(e){}

    try {
      var origPush = history.pushState.bind(history);
      var origReplace = history.replaceState.bind(history);
      history.pushState = function(s,t,u){ try { return origPush(s,t,u); } catch(e){} };
      history.replaceState = function(s,t,u){ try { return origReplace(s,t,u); } catch(e){} };
    } catch(e){}

    try {
      window.open = function(u){
        try {
          if (typeof u === 'string' && u.trim()) {
            var abs = new URL(u, CANONICAL).toString();
            if (abs.indexOf('http://') === 0 || abs.indexOf('https://') === 0) {
              window.parent.postMessage({ source: 'autopilot-bridge', token: TOKEN, type: 'NAVIGATE', payload: { url: abs } }, '*');
            }
          }
        } catch(e){}
        return null;
      };
    } catch(e){}

    function toRelayUrl(rawUrl) {
      if (!rawUrl || typeof rawUrl !== 'string') return null;
      if (rawUrl.indexOf(RELAY_BASE) === 0 || rawUrl.indexOf('data:') === 0 || rawUrl.indexOf('blob:') === 0) return null;
      try {
        var resolved = new URL(rawUrl, CANONICAL);
        if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return null;
        if (canonicalOrigin && resolved.origin === canonicalOrigin) {
          return RELAY_BASE + encodeURIComponent(resolved.toString());
        }
      } catch(e){}
      return null;
    }

    if (typeof window.fetch === 'function') {
      var origFetch = window.fetch.bind(window);
      window.fetch = function(input, init) {
        try {
          var method = ((init && init.method) || (typeof input !== 'string' && input && input.method) || 'GET').toUpperCase();
          var rawUrl = typeof input === 'string' ? input : (input && input.url ? input.url : '');
          if (method === 'GET' || method === 'HEAD') {
            var relayed = toRelayUrl(rawUrl);
            if (relayed) {
              var nextInit = init ? Object.assign({}, init, { credentials: 'omit' }) : { credentials: 'omit' };
              return origFetch(relayed, nextInit);
            }
          }
        } catch(e){}
        return origFetch(input, init);
      };
    }

    if (typeof XMLHttpRequest !== 'undefined' && XMLHttpRequest.prototype && XMLHttpRequest.prototype.open) {
      var origXhrOpen = XMLHttpRequest.prototype.open;
      XMLHttpRequest.prototype.open = function(method, url) {
        try {
          if (String(method || 'GET').toUpperCase() === 'GET') {
            var relayed = toRelayUrl(typeof url === 'string' ? url : String(url));
            if (relayed) {
              var args = Array.prototype.slice.call(arguments);
              args[1] = relayed;
              return origXhrOpen.apply(this, args);
            }
          }
        } catch(e){}
        return origXhrOpen.apply(this, arguments);
      };
    }

    function makeMemStorage(){
      var map = Object.create(null);
      return {
        get length(){ return Object.keys(map).length; },
        key: function(i){ return Object.keys(map)[i] || null; },
        getItem: function(k){ return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null; },
        setItem: function(k,v){ map[String(k)] = String(v); },
        removeItem: function(k){ delete map[String(k)]; },
        clear: function(){ map = Object.create(null); }
      };
    }
    try { window.localStorage.getItem('__ap_t'); } catch(e) {
      try { Object.defineProperty(window, 'localStorage', { value: makeMemStorage(), configurable: true }); } catch(_){}
    }
    try { window.sessionStorage.getItem('__ap_t'); } catch(e) {
      try { Object.defineProperty(window, 'sessionStorage', { value: makeMemStorage(), configurable: true }); } catch(_){}
    }
    try { void document.cookie; } catch(e) {
      var memCookie = '';
      try {
        Object.defineProperty(document, 'cookie', {
          get: function(){ return memCookie; },
          set: function(v){ memCookie = String(v); },
          configurable: true
        });
      } catch(_){}
    }
  })();</script>`;

  const headInjection = [
    `<base href="${escapeHtmlAttr(canonicalUrl)}" />`,
    '<meta name="referrer" content="no-referrer" />',
    headCompatShim,
    '<style data-autopilot-scroll="1">html, body { min-height: 100%; overflow-y: auto; -webkit-overflow-scrolling: touch; }</style>',
  ].join('\n');

  const bridge = buildBridgeScript(token, canonicalUrl);

  let wrapped = cleaned;
  if (/<head[^>]*>/i.test(wrapped)) {
    wrapped = wrapped.replace(/<head[^>]*>/i, (match) => `${match}\n${headInjection}`);
  } else if (/<html[^>]*>/i.test(wrapped)) {
    wrapped = wrapped.replace(/<html[^>]*>/i, (match) => `${match}\n<head>\n${headInjection}\n</head>`);
  } else if (/<!doctype[^>]*>/i.test(wrapped)) {
    wrapped = wrapped.replace(/<!doctype[^>]*>/i, (match) => `${match}\n<head>\n${headInjection}\n</head>`);
  } else {
    wrapped = `<!doctype html>\n<html><head>\n${headInjection}\n</head><body>\n${wrapped}\n</body></html>`;
  }

  if (/<\/body>/i.test(wrapped)) {
    wrapped = wrapped.replace(/<\/body>/i, `${bridge}\n</body>`);
  } else if (/<\/html>/i.test(wrapped)) {
    wrapped = wrapped.replace(/<\/html>/i, `${bridge}\n</html>`);
  } else {
    wrapped = `${wrapped}\n${bridge}`;
  }

  return { wrappedHtml: wrapped, pageTitle };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, version: '3.1.0' });
  });

  // Live VPN / Residential Proxy Egress Verification (Strictly USA, Germany, Canada ONLY)
  app.post('/api/network/verify', async (req: Request, res: Response) => {
    const start = Date.now();
    try {
      const proxy = await parseAndValidateProxy(req.body?.proxy);
      if (!proxy) {
        res.status(422).json({
          ok: false,
          code: 'GEO_LOCK_PROXY_REQUIRED',
          error:
            'Direct server egress is disabled. Connect a USA (US), Germany (DE), or Canada (CA) VPN/Proxy.',
          latencyMs: Date.now() - start,
        });
        return;
      }

      const probeHeaders = {
        'User-Agent': BROWSER_PROFILES['Desktop Linux Chrome'].ua,
        Accept: 'application/json, text/plain, */*',
      };
      let egressIp = '';
      try {
        const ipify = await performNodeRequest(
          new URL('https://api.ipify.org?format=json'),
          probeHeaders,
          proxy,
          5500
        );
        if (ipify.status >= 200 && ipify.status < 300) {
          const parsed = JSON.parse(ipify.body.toString('utf8')) as { ip?: string };
          egressIp = typeof parsed.ip === 'string' ? parsed.ip.trim() : '';
        }
      } catch {
        // Fall through to secondary IP probe
      }

      if (!egressIp || net.isIP(egressIp) === 0) {
        const fallback = await performNodeRequest(
          new URL('https://checkip.amazonaws.com'),
          probeHeaders,
          proxy,
          4500
        );
        if (fallback.status >= 200 && fallback.status < 300) {
          egressIp = fallback.body.toString('utf8').trim().split(/\s+/)[0] || '';
        }
      }

      if (!egressIp || net.isIP(egressIp) === 0) {
        throw new Error('Egress verification endpoint returned an empty or invalid IP.');
      }

      const geo = await lookupIpGeo(egressIp);
      if (!geo || !isAllowedGeoCountry(geo.countryCode)) {
        const detected = geo ? `${geo.countryName} (${geo.countryCode})` : 'Unknown region';
        res.status(422).json({
          ok: false,
          code: 'GEO_LOCK_REGION_BLOCKED',
          egressIp,
          countryCode: geo?.countryCode ?? 'XX',
          error: `Blocked: Proxy egress location is ${detected}. Only USA (US), Germany (DE), and Canada (CA) are allowed.`,
          latencyMs: Date.now() - start,
        });
        return;
      }

      const latencyMs = Date.now() - start;
      res.json({
        ok: true,
        egressIp,
        countryCode: geo.countryCode,
        countryName: GEO_COUNTRY_NAMES[geo.countryCode],
        isp: geo.isp,
        latencyMs,
        routedVia: 'proxy',
        proxyEndpoint: `${proxy.protocol}://${proxy.host}:${proxy.port}`,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Live VPN/Proxy verification failed.';
      res.status(422).json({
        ok: false,
        code: 'PROXY_TRANSPORT_ERROR',
        error: message,
        latencyMs: Date.now() - start,
      });
    }
  });

  // Discover & Live-Test Free Public Residential / SOCKS5 / HTTP Proxies (Strictly GeoIP-Verified USA, Germany & Canada ONLY)
  app.post('/api/network/free-proxies', async (req: Request, res: Response) => {
    const maxWanted = Math.min(10, Math.max(1, Number(req.body?.limit) || 6));
    const requestedRaw: unknown[] = Array.isArray(req.body?.countries) ? req.body.countries : [];
    const requestedCountries = requestedRaw
      .map((c) => String(c || '').toUpperCase())
      .filter((c): c is AllowedGeoCountry => isAllowedGeoCountry(c));
    const targetCountries: AllowedGeoCountry[] =
      requestedCountries.length > 0 ? Array.from(new Set(requestedCountries)) : ['US', 'DE', 'CA'];
    const targetCountrySet = new Set<AllowedGeoCountry>(targetCountries);

    interface CandidateProxy {
      protocol: 'http' | 'socks5';
      host: string;
      port: number;
      country: AllowedGeoCountry;
      isp: string;
      isResidential: boolean;
    }

    const residentialPattern =
      /telecom|telkom|cox|comcast|verizon|at&t|charter|spectrum|rogers|bell|telus|shaw|videotron|vodafone|telekom|deutsche|kabel|unitymedia|o2|fuse|broadband|cable|fiber|mobile|isp|residential/i;

    const byCountry: Record<AllowedGeoCountry, CandidateProxy[]> = {
      US: [],
      DE: [],
      CA: [],
    };
    const seen = new Set<string>();

    const addCandidate = (c: Omit<CandidateProxy, 'isResidential'>) => {
      if (!targetCountrySet.has(c.country)) return;
      const key = `${c.protocol}://${c.host}:${c.port}`;
      if (seen.has(key)) return;
      if (!c.host || !Number.isInteger(c.port) || c.port < 1 || c.port > 65535) return;
      seen.add(key);
      byCountry[c.country].push({
        ...c,
        isResidential: residentialPattern.test(c.isp),
      });
    };

    const feedHeaders = {
      'User-Agent': BROWSER_PROFILES['Desktop Linux Chrome'].ua,
      Accept: 'application/json, text/plain, */*',
    };

    // 1. Fetch ProxyScrape v4 JSON feed (rich US/DE/CA alive HTTPS/SOCKS5 pool with ISP metadata)
    const fetchProxyScrapeV4 = async () => {
      try {
        const ccParam = targetCountries.join(',');
        const resp = await performNodeRequest(
          new URL(
            `https://api.proxyscrape.com/v4/free-proxy-list/get?request=display_proxies&proxy_format=protocolipport&format=json&country=${ccParam}&timeout=5000`
          ),
          feedHeaders,
          null,
          5500
        );
        if (resp.status !== 200) return;
        const parsed = JSON.parse(resp.body.toString('utf8')) as {
          proxies?: Array<{
            alive?: boolean;
            protocol?: string;
            ssl?: boolean;
            ip?: string;
            port?: number;
            ip_data?: { countryCode?: string; isp?: string };
          }>;
        };
        for (const item of parsed.proxies ?? []) {
          if (!item.alive || !item.ip || !item.port) continue;
          const proto =
            item.protocol === 'socks5'
              ? 'socks5'
              : item.protocol === 'http' && item.ssl
                ? 'http'
                : null;
          if (!proto) continue;
          const cc = (item.ip_data?.countryCode || '').toUpperCase();
          if (!isAllowedGeoCountry(cc)) continue;
          addCandidate({
            protocol: proto,
            host: String(item.ip).trim(),
            port: Number(item.port),
            country: cc,
            isp: item.ip_data?.isp || `${GEO_COUNTRY_NAMES[cc]} ${proto.toUpperCase()} Node`,
          });
        }
      } catch {
        // Ignore feed error and rely on secondary sources
      }
    };

    // 2. Fetch GeoNode + ProxyScrape v2 per target country (great for extra CA & DE coverage)
    const fetchCountryFeeds = async (cc: AllowedGeoCountry) => {
      const [geoRes, psSocksRes, psHttpRes] = await Promise.allSettled([
        performNodeRequest(
          new URL(
            `https://proxylist.geonode.com/api/proxy-list?limit=25&page=1&sort_by=lastChecked&sort_type=desc&protocols=socks5%2Chttp&country=${cc}`
          ),
          feedHeaders,
          null,
          5500
        ),
        performNodeRequest(
          new URL(
            `https://api.proxyscrape.com/v2/?request=displayproxies&protocol=socks5&timeout=4500&country=${cc}`
          ),
          feedHeaders,
          null,
          4500
        ),
        performNodeRequest(
          new URL(
            `https://api.proxyscrape.com/v2/?request=displayproxies&protocol=http&timeout=4500&country=${cc}&ssl=yes`
          ),
          feedHeaders,
          null,
          4500
        ),
      ]);

      if (geoRes.status === 'fulfilled' && geoRes.value.status === 200) {
        try {
          const parsed = JSON.parse(geoRes.value.body.toString('utf8')) as {
            data?: Array<{
              ip?: string;
              port?: string | number;
              protocols?: string[];
              country?: string;
              isp?: string;
            }>;
          };
          for (const item of parsed.data ?? []) {
            const proto = item.protocols?.includes('socks5')
              ? 'socks5'
              : item.protocols?.includes('http')
                ? 'http'
                : null;
            if (!proto || !item.ip) continue;
            const itemCc = typeof item.country === 'string' ? item.country.toUpperCase() : cc;
            if (!isAllowedGeoCountry(itemCc)) continue;
            addCandidate({
              protocol: proto,
              host: String(item.ip).trim(),
              port: Number(item.port),
              country: itemCc,
              isp: typeof item.isp === 'string' && item.isp ? item.isp : `${itemCc} Node`,
            });
          }
        } catch {
          // Ignore malformed feed response
        }
      }

      const parsePlainLines = (raw: string, protocol: 'http' | 'socks5') => {
        const lines = raw
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
          .slice(0, 20);
        for (const line of lines) {
          const [host, portStr] = line.split(':');
          if (host && portStr) {
            addCandidate({
              protocol,
              host: host.trim(),
              port: Number(portStr.trim()),
              country: cc,
              isp: protocol === 'socks5' ? `${cc} SOCKS5 VPN` : `${cc} HTTPS Proxy`,
            });
          }
        }
      };

      if (psSocksRes.status === 'fulfilled' && psSocksRes.value.status === 200) {
        parsePlainLines(psSocksRes.value.body.toString('utf8'), 'socks5');
      }
      if (psHttpRes.status === 'fulfilled' && psHttpRes.value.status === 200) {
        parsePlainLines(psHttpRes.value.body.toString('utf8'), 'http');
      }
    };

    await Promise.all([
      fetchProxyScrapeV4(),
      ...targetCountries.map((cc) => fetchCountryFeeds(cc)),
    ]);

    // Prioritize residential ISPs first inside each country, then round-robin interleave US, DE, CA
    for (const cc of targetCountries) {
      byCountry[cc].sort((a, b) => Number(b.isResidential) - Number(a.isResidential));
    }

    const probePool: CandidateProxy[] = [];
    const maxLen = Math.max(...targetCountries.map((cc) => byCountry[cc].length), 0);
    for (let idx = 0; idx < maxLen && probePool.length < 64; idx += 1) {
      for (const cc of targetCountries) {
        const item = byCountry[cc][idx];
        if (item) probePool.push(item);
      }
    }

    const verified: Array<{
      label: string;
      kind: 'residential' | 'vpn_gateway';
      protocol: 'http' | 'socks5';
      host: string;
      port: number;
      country: AllowedGeoCountry;
      isp: string;
      lastCheckedIp: string;
      lastLatencyMs: number;
    }> = [];

    const ipCheckUrl = new URL('https://api.ipify.org?format=json');

    const testOne = async (cand: CandidateProxy) => {
      const validatedProxy = await parseAndValidateProxy({
        protocol: cand.protocol,
        host: cand.host,
        port: cand.port,
      });
      if (!validatedProxy) return null;

      const start = Date.now();
      const resp = await performNodeRequest(
        ipCheckUrl,
        {
          'User-Agent': BROWSER_PROFILES['Desktop Linux Chrome'].ua,
          Accept: 'application/json',
        },
        validatedProxy,
        4200
      );
      if (resp.status < 200 || resp.status >= 300) return null;

      const parsed = JSON.parse(resp.body.toString('utf8')) as { ip?: string };
      const egressIp = typeof parsed.ip === 'string' ? parsed.ip.trim() : '';
      if (!egressIp || net.isIP(egressIp) === 0) return null;

      // Live GeoIP verify the ACTUAL egress IP country — strictly accept ONLY US, DE, CA!
      const geo = await lookupIpGeo(egressIp);
      if (!geo || !isAllowedGeoCountry(geo.countryCode) || !targetCountrySet.has(geo.countryCode)) {
        return null;
      }

      const verifiedCountry: AllowedGeoCountry = geo.countryCode;
      const finalIsp = geo.isp || cand.isp;
      const latencyMs = Date.now() - start;
      const isResidential = residentialPattern.test(finalIsp);
      const shortIsp = finalIsp.length > 24 ? `${finalIsp.slice(0, 24).trim()}…` : finalIsp;

      return {
        label: `${GEO_COUNTRY_NAMES[verifiedCountry]} · ${shortIsp}`,
        kind: (isResidential ? 'residential' : 'vpn_gateway') as 'residential' | 'vpn_gateway',
        protocol: cand.protocol,
        host: cand.host,
        port: cand.port,
        country: verifiedCountry,
        isp: finalIsp,
        lastCheckedIp: egressIp,
        lastLatencyMs: latencyMs,
      };
    };

    const seenVerifiedEndpoints = new Set<string>();
    const seenVerifiedIps = new Set<string>();
    const BATCH_SIZE = 20;
    let testedCount = 0;

    for (let i = 0; i < probePool.length && verified.length < maxWanted; i += BATCH_SIZE) {
      const slice = probePool.slice(i, i + BATCH_SIZE);
      testedCount += slice.length;
      const results = await Promise.allSettled(slice.map((c) => testOne(c)));
      for (const r of results) {
        if (r.status === 'fulfilled' && r.value) {
          const endpointKey = `${r.value.protocol}://${r.value.host}:${r.value.port}`;
          if (
            seenVerifiedEndpoints.has(endpointKey) ||
            seenVerifiedIps.has(r.value.lastCheckedIp)
          ) {
            continue;
          }
          seenVerifiedEndpoints.add(endpointKey);
          seenVerifiedIps.add(r.value.lastCheckedIp);
          verified.push(r.value);
        }
      }
    }

    // Prioritize fastest responsive US/DE/CA nodes first (small 400ms preference for residential ISPs)
    verified.sort((a, b) => {
      const scoreA = a.lastLatencyMs - (a.kind === 'residential' ? 400 : 0);
      const scoreB = b.lastLatencyMs - (b.kind === 'residential' ? 400 : 0);
      return scoreA - scoreB;
    });

    res.json({
      ok: verified.length > 0,
      testedCount,
      allowedRegions: targetCountries,
      proxies: verified.slice(0, maxWanted),
      error:
        verified.length === 0
          ? `No live GeoIP-verified ${targetCountries.join('/')} proxy responded fast enough. Click Scan again or add a custom US/DE/CA Residential VPN.`
          : undefined,
    });
  });

  // Safe GET-only CORS Relay for SPA sub-requests — strictly routes through the tab's verified US/DE/CA proxy!
  app.get('/api/browser/relay', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query?.url === 'string' ? req.query.url.trim() : '';
    const token = typeof req.query?.token === 'string' ? req.query.token.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ ok: false, error: 'Missing url query parameter.' });
      return;
    }

    const sessionProxy = token ? getSessionProxy(token) : null;
    if (!sessionProxy) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.status(422).json({
        ok: false,
        code: 'GEO_LOCK_PROXY_REQUIRED',
        error: 'USA, Germany, or Canada VPN proxy session required for relayed requests.',
      });
      return;
    }

    try {
      const result = await fetchWithSafeRedirects(rawUrl, 'Chromium Mobile 134', sessionProxy);
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Content-Type', result.contentType || 'application/octet-stream');
      res.setHeader('Cache-Control', 'public, max-age=120');
      const safeStatus =
        result.status === 403 ||
        result.status === 502 ||
        result.status === 503 ||
        result.status === 504
          ? 422
          : result.status;
      res.status(safeStatus).send(result.bodyText);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Relay fetch failed.';
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.status(422).json({ ok: false, code: 'PROXY_TRANSPORT_ERROR', error: msg });
    }
  });

  // Live Browser Fetch (Strictly USA, Germany & Canada VPN/Proxy ONLY — zero direct non-US/DE/CA egress)
  app.post('/api/browser/load', async (req: Request, res: Response) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    const profileKey =
      typeof req.body?.browserProfile === 'string'
        ? req.body.browserProfile
        : 'Chromium Mobile 134';
    const rawToken = typeof req.body?.token === 'string' ? req.body.token : '';
    const token = /^[a-zA-Z0-9_-]{4,48}$/.test(rawToken) ? rawToken : 'ap-bridge';
    const claimedCountry =
      typeof req.body?.proxyCountry === 'string' ? req.body.proxyCountry.trim().toUpperCase() : '';

    if (!rawUrl) {
      res.status(400).json({ ok: false, error: 'Missing url parameter.' });
      return;
    }

    const fwdProto = (req.get('x-forwarded-proto') || req.protocol || 'http').split(',')[0].trim();
    const hostHeader = req.get('host') || `localhost:${PORT}`;
    const relayOrigin = `${fwdProto}://${hostHeader}`;

    const loadStart = Date.now();

    try {
      const primaryProxy = await parseAndValidateProxy(req.body?.proxy);
      if (!primaryProxy) {
        res.status(422).json({
          ok: false,
          code: 'GEO_LOCK_PROXY_REQUIRED',
          error:
            'USA (US), Germany (DE), or Canada (CA) VPN/Proxy is required. Direct server egress is blocked.',
        });
        return;
      }

      if (claimedCountry && !isAllowedGeoCountry(claimedCountry)) {
        res.status(422).json({
          ok: false,
          code: 'GEO_LOCK_REGION_BLOCKED',
          error: `Blocked proxy region (${claimedCountry}). Only USA (US), Germany (DE), and Canada (CA) are allowed.`,
        });
        return;
      }

      const validateAllowedGeoProxy = async (
        candidate: ProxyRequestConfig,
        countryHint: string
      ): Promise<{ ok: true; proxy: ProxyRequestConfig } | { ok: false; error: string }> => {
        if (countryHint && !isAllowedGeoCountry(countryHint)) {
          return {
            ok: false,
            error: `Blocked proxy region (${countryHint}). Only USA (US), Germany (DE), and Canada (CA) are allowed.`,
          };
        }
        if (net.isIP(candidate.host) !== 0) {
          const hostGeo = await lookupIpGeo(candidate.host);
          if (hostGeo && !isAllowedGeoCountry(hostGeo.countryCode)) {
            return {
              ok: false,
              error: `Blocked: Proxy IP ${candidate.host} is located in ${hostGeo.countryName} (${hostGeo.countryCode}). Only USA (US), Germany (DE), and Canada (CA) are allowed.`,
            };
          }
        }
        return { ok: true, proxy: candidate };
      };

      const primaryCheck = await validateAllowedGeoProxy(primaryProxy, claimedCountry);
      if (!primaryCheck.ok) {
        res.status(422).json({
          ok: false,
          code: 'GEO_LOCK_REGION_BLOCKED',
          error: primaryCheck.error,
        });
        return;
      }

      // Build ordered candidate list: primary + up to 2 fallback US/DE/CA proxies for fast hedged racing
      const candidates: ProxyRequestConfig[] = [primaryProxy];
      const seenEndpoints = new Set<string>([
        `${primaryProxy.protocol}://${primaryProxy.host}:${primaryProxy.port}`,
      ]);
      const rawFallbacks: unknown[] = Array.isArray(req.body?.fallbackProxies)
        ? req.body.fallbackProxies.slice(0, 3)
        : [];
      for (const rawFb of rawFallbacks) {
        if (candidates.length >= 3) break;
        const parsedFb = await parseAndValidateProxy(rawFb);
        if (!parsedFb) continue;
        const epKey = `${parsedFb.protocol}://${parsedFb.host}:${parsedFb.port}`;
        if (seenEndpoints.has(epKey)) continue;
        const fbCountry =
          typeof (rawFb as { country?: unknown })?.country === 'string'
            ? String((rawFb as { country?: string }).country).trim().toUpperCase()
            : '';
        const fbCheck = await validateAllowedGeoProxy(parsedFb, fbCountry);
        if (!fbCheck.ok) continue;
        seenEndpoints.add(epKey);
        candidates.push(parsedFb);
      }

      const failedProxyEndpoints: string[] = [];
      let lastErrorMessage = 'Failed to load URL through US/DE/CA VPN proxy.';

      type LoadAttemptResult = {
        proxy: ProxyRequestConfig;
        endpoint: string;
        result: Awaited<ReturnType<typeof fetchWithSafeRedirects>>;
        emptyBody: boolean;
      };

      const computeEmptyBody = (bodyText: string, contentType: string): boolean => {
        const isHtml =
          contentType.includes('text/html') || contentType.includes('application/xhtml+xml');
        if (!isHtml) return false;
        const stripped = bodyText
          .replace(/<script[\s\S]*?<\/script>/gi, '')
          .replace(/<style[\s\S]*?<\/style>/gi, '')
          .replace(/<[^>]+>/g, '')
          .trim();
        return bodyText.trim().length < 60 && stripped.length === 0;
      };

      // Hedged parallel race: launch primary immediately, hedge fallback #1 at 1200ms, #2 at 2200ms
      // (or immediately if earlier candidate fails). First non-empty page wins!
      const winner = await new Promise<LoadAttemptResult | null>((resolveWinner) => {
        let settled = false;
        let completed = 0;
        let bestEmptyFallback: LoadAttemptResult | null = null;
        const launched = new Array<boolean>(candidates.length).fill(false);
        const timers: ReturnType<typeof setTimeout>[] = [];

        const finish = (win: LoadAttemptResult | null) => {
          if (settled) return;
          settled = true;
          for (const t of timers) clearTimeout(t);
          resolveWinner(win);
        };

        const launchCandidate = (idx: number) => {
          if (settled || idx >= candidates.length || launched[idx]) return;
          launched[idx] = true;
          const candidate = candidates[idx];
          const endpoint = `${candidate.protocol}://${candidate.host}:${candidate.port}`;

          fetchWithSafeRedirects(rawUrl, profileKey, candidate, 7500)
            .then((result) => {
              if (settled) return;
              const isEmpty = computeEmptyBody(result.bodyText, result.contentType);
              const attempt: LoadAttemptResult = {
                proxy: candidate,
                endpoint,
                result,
                emptyBody: isEmpty,
              };
              if (!isEmpty) {
                finish(attempt);
                return;
              }
              if (!bestEmptyFallback) {
                bestEmptyFallback = attempt;
              }
              // Immediately launch next candidate to look for a non-empty page
              if (idx + 1 < candidates.length) {
                launchCandidate(idx + 1);
              }
              completed += 1;
              if (completed >= candidates.length) {
                finish(bestEmptyFallback);
              }
            })
            .catch((err) => {
              if (settled) return;
              failedProxyEndpoints.push(endpoint);
              lastErrorMessage =
                err instanceof Error ? err.message : 'Failed to load URL through proxy.';
              // Immediately start the next backup proxy without waiting for stagger timer
              if (idx + 1 < candidates.length) {
                launchCandidate(idx + 1);
              }
              completed += 1;
              if (completed >= candidates.length) {
                finish(bestEmptyFallback);
              }
            });
        };

        launchCandidate(0);
        if (candidates.length > 1) {
          timers.push(setTimeout(() => launchCandidate(1), 1200));
        }
        if (candidates.length > 2) {
          timers.push(setTimeout(() => launchCandidate(2), 2200));
        }
      });

      if (!winner) {
        res.status(422).json({
          ok: false,
          code: 'PROXY_TRANSPORT_ERROR',
          error: lastErrorMessage,
          failedProxyEndpoints,
          loadDurationMs: Date.now() - loadStart,
        });
        return;
      }

      const { proxy: winningProxy, endpoint: winningEndpoint, result, emptyBody } = winner;
      rememberSessionProxy(token, winningProxy);

      const isHtml =
        result.contentType.includes('text/html') ||
        result.contentType.includes('application/xhtml+xml');

      if (!isHtml) {
        const escapedText = result.bodyText
          .slice(0, 20000)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');
        const fallbackDoc = `<!doctype html><html><head><title>${escapeHtmlAttr(
          result.finalUrl
        )}</title><style>body{font-family:monospace;padding:20px;background:#fff;color:#0f172a;white-space:pre-wrap;word-break:break-word;font-size:13px;}</style></head><body>${escapedText}</body></html>`;
        const { wrappedHtml, pageTitle } = injectIntoHtml(
          fallbackDoc,
          result.finalUrl,
          token,
          relayOrigin
        );
        res.json({
          ok: true,
          canonicalUrl: result.finalUrl,
          status: result.status,
          title: pageTitle || result.finalUrl,
          html: wrappedHtml,
          emptyBody: false,
          frameBlocked: result.frameBlocked,
          redirectHops: result.redirectHops,
          routedVia: winningEndpoint,
          usedProxyEndpoint: winningEndpoint,
          failedProxyEndpoints,
          loadDurationMs: Date.now() - loadStart,
        });
        return;
      }

      const { wrappedHtml, pageTitle } = injectIntoHtml(
        result.bodyText,
        result.finalUrl,
        token,
        relayOrigin
      );

      res.json({
        ok: true,
        canonicalUrl: result.finalUrl,
        status: result.status,
        title: pageTitle || new URL(result.finalUrl).hostname,
        html: wrappedHtml,
        emptyBody,
        frameBlocked: result.frameBlocked,
        redirectHops: result.redirectHops,
        routedVia: winningEndpoint,
        usedProxyEndpoint: winningEndpoint,
        failedProxyEndpoints,
        loadDurationMs: Date.now() - loadStart,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load URL.';
      res.status(422).json({
        ok: false,
        code: 'PROXY_TRANSPORT_ERROR',
        error: message,
        loadDurationMs: Date.now() - loadStart,
      });
    }
  });

  // Guarantee /api/* routes always return JSON and never fall through to Vite HTML
  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ ok: false, error: 'API endpoint not found.' });
  });

  app.use(
    (
      err: unknown,
      req: Request,
      res: Response,
      next: express.NextFunction
    ) => {
      if (req.path.startsWith('/api/')) {
        const msg = err instanceof Error ? err.message : 'Unexpected API error.';
        res.status(500).json({ ok: false, error: msg });
        return;
      }
      next(err);
    }
  );

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AutoPilot v3.1.0 server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
