const SESSION_COOKIE = 'lc_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const PBKDF2_ITERS = 100000;
const MAX_WALLET_CARDS = 40;
const MAX_WALLET_BODY_BYTES = 160 * 1024;
const USERNAME_RE = /^[a-z0-9][a-z0-9_-]{2,31}$/;

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extraHeaders },
  });
}

function bytesToB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

function b64ToBytes(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

function bytesToHex(bytes) {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(value) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return bytesToHex(new Uint8Array(buf));
}

function randomToken(byteLen = 32) {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return bytesToB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function hashPassword(password) {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: PBKDF2_ITERS, hash: 'SHA-256' }, key, 256);
  return 'pbkdf2$' + PBKDF2_ITERS + '$' + bytesToB64(salt) + '$' + bytesToB64(new Uint8Array(bits));
}

async function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iterations = Number(parts[1]);
  if (!Number.isFinite(iterations) || iterations < 1000 || iterations > PBKDF2_ITERS) return false;
  const salt = b64ToBytes(parts[2]);
  const expected = b64ToBytes(parts[3]);
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, key, expected.length * 8);
  const actual = new Uint8Array(bits);
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
  return diff === 0;
}

function parseCookies(header) {
  const map = {};
  if (!header) return map;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    map[k] = v;
  }
  return map;
}

function makeSessionCookie(token, maxAgeSeconds) {
  return SESSION_COOKIE + '=' + token + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + maxAgeSeconds;
}

function checkSameOrigin(request, url) {
  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin) return false;
  return true;
}

async function getSessionUser(request, env) {
  const cookies = parseCookies(request.headers.get('Cookie'));
  const rawToken = cookies[SESSION_COOKIE];
  if (!rawToken) return null;
  const tokenHash = await sha256Hex(rawToken);
  const now = Date.now();
  const row = await env.DB.prepare(
    'SELECT s.token_hash, u.username, u.password_hash FROM sessions s JOIN users u ON u.username = s.username WHERE s.token_hash = ? AND s.expires_at > ?'
  ).bind(tokenHash, now).first();
  if (!row) return null;
  return { tokenHash: row.token_hash, username: row.username, hasPassword: Boolean(row.password_hash) };
}

async function createSession(env, username) {
  const token = randomToken(32);
  const tokenHash = await sha256Hex(token);
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now),
    env.DB.prepare('INSERT INTO sessions (token_hash, username, expires_at) VALUES (?, ?, ?)').bind(tokenHash, username, expiresAt),
  ]);
  return token;
}

async function loadWalletRows(env, username) {
  const res = await env.DB.prepare(
    'SELECT card_json FROM wallet_cards WHERE username = ? ORDER BY position ASC'
  ).bind(username).all();
  const cards = [];
  for (const r of (res.results || [])) {
    try {
      cards.push(JSON.parse(r.card_json));
    } catch {
      // Skip malformed row.
    }
  }
  return cards;
}

async function handleAuthMe(request, env) {
  const session = await getSessionUser(request, env);
  if (!session) return json({ user: null });
  return json({ user: { username: session.username, hasPassword: session.hasPassword } });
}

async function handleAuthConnect(request, env, url) {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (!checkSameOrigin(request, url)) return json({ error: 'Forbidden' }, 403);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  const username = (body && typeof body.username === 'string' ? body.username : '').trim().toLowerCase();
  const password = body && typeof body.password === 'string' ? body.password : '';

  if (!USERNAME_RE.test(username)) {
    return json({ error: 'Username must be 3–32 chars (letters, numbers, _ or -).' }, 400);
  }
  if (password.length > 128) {
    return json({ error: 'Password is too long.' }, 400);
  }

  const existing = await env.DB.prepare(
    'SELECT username, password_hash FROM users WHERE username = ?'
  ).bind(username).first();

  if (!existing) {
    if (password && password.length < 6) {
      return json({ error: 'Password must be at least 6 characters.' }, 400);
    }
    const nowIso = new Date().toISOString();
    const pwHash = password ? await hashPassword(password) : null;
    await env.DB.prepare(
      'INSERT INTO users (username, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?)'
    ).bind(username, pwHash, nowIso, nowIso).run();

    const token = await createSession(env, username);
    return json(
      { user: { username, hasPassword: Boolean(pwHash) }, cards: [] },
      200,
      { 'Set-Cookie': makeSessionCookie(token, Math.floor(SESSION_TTL_MS / 1000)) },
    );
  }

  const hasPassword = Boolean(existing.password_hash);
  if (hasPassword) {
    if (!password) {
      return json({ needsPassword: true, error: 'This username is password-protected.' }, 401);
    }
    const ok = await verifyPassword(password, existing.password_hash);
    if (!ok) {
      return json({ needsPassword: true, error: 'Incorrect password.' }, 401);
    }
  }

  const token = await createSession(env, username);
  const cards = await loadWalletRows(env, username);
  return json(
    { user: { username, hasPassword }, cards },
    200,
    { 'Set-Cookie': makeSessionCookie(token, Math.floor(SESSION_TTL_MS / 1000)) },
  );
}

async function handleAuthPassword(request, env, url) {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (!checkSameOrigin(request, url)) return json({ error: 'Forbidden' }, 403);

  const session = await getSessionUser(request, env);
  if (!session) return json({ error: 'Not signed in.' }, 401);
  if (session.hasPassword) return json({ error: 'Password is already set for this username.' }, 409);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  const password = body && typeof body.password === 'string' ? body.password : '';
  if (password.length < 6 || password.length > 128) {
    return json({ error: 'Password must be 6–128 characters.' }, 400);
  }

  const pwHash = await hashPassword(password);
  const nowIso = new Date().toISOString();
  await env.DB.prepare(
    'UPDATE users SET password_hash = ?, updated_at = ? WHERE username = ? AND password_hash IS NULL'
  ).bind(pwHash, nowIso, session.username).run();

  return json({ user: { username: session.username, hasPassword: true } });
}

async function handleAuthLogout(request, env, url) {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (!checkSameOrigin(request, url)) return json({ error: 'Forbidden' }, 403);

  const session = await getSessionUser(request, env);
  if (session) {
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(session.tokenHash).run();
  }
  return json({ ok: true }, 200, { 'Set-Cookie': makeSessionCookie('', 0) });
}

async function handleWallet(request, env, url) {
  const session = await getSessionUser(request, env);
  if (!session) return json({ error: 'Not signed in.' }, 401);

  if (request.method === 'GET') {
    const cards = await loadWalletRows(env, session.username);
    return json({ cards });
  }

  if (request.method === 'PUT') {
    if (!checkSameOrigin(request, url)) return json({ error: 'Forbidden' }, 403);
    const rawText = await request.text();
    if (rawText.length > MAX_WALLET_BODY_BYTES) {
      return json({ error: 'Wallet payload too large.' }, 413);
    }

    let body;
    try {
      body = JSON.parse(rawText);
    } catch {
      return json({ error: 'Invalid JSON body' }, 400);
    }

    if (!body || !Array.isArray(body.cards)) {
      return json({ error: 'Expected cards array.' }, 400);
    }

    const validCards = [];
    const seen = new Set();
    for (const c of body.cards) {
      if (validCards.length >= MAX_WALLET_CARDS) break;
      if (!c || typeof c !== 'object' || typeof c.id !== 'string' || !c.id.trim() || typeof c.name !== 'string' || typeof c.bank !== 'string') {
        continue;
      }
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      validCards.push(c);
    }

    const nowIso = new Date().toISOString();
    const stmts = [env.DB.prepare('DELETE FROM wallet_cards WHERE username = ?').bind(session.username)];
    validCards.forEach((card, idx) => {
      stmts.push(
        env.DB.prepare(
          'INSERT INTO wallet_cards (username, card_id, card_json, position, updated_at) VALUES (?, ?, ?, ?, ?)'
        ).bind(session.username, card.id, JSON.stringify(card), idx, nowIso)
      );
    });
    await env.DB.batch(stmts);

    return json({ cards: validCards });
  }

  return json({ error: 'Method not allowed' }, 405);
}

function slugify(value) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
}

function extractJsonObject(raw) {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) return fenced[1].trim();
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start !== -1 && end > start) return raw.slice(start, end + 1);
  return raw.trim();
}

const EXCLUDED_DOMAINS = [
  'instagram.com',
  'facebook.com',
  'youtube.com',
  'x.com',
  'twitter.com',
  'quora.com',
  'pinterest.com',
  'linkedin.com',
  'credit.letsthinkwise.com',
  'cardrecommend.com',
];

const OFFICIAL_DOMAIN_HINTS = [
  '.bank.in',
  'hdfcbank.com',
  'icicibank.com',
  'axisbank.com',
  'sbicard.com',
  'idfcfirstbank.com',
  'aubank.in',
  'kotak.com',
  'indusind.com',
  'yesbank.in',
  'americanexpress.com',
  'hsbc.co.in',
  'rblbank.com',
  'sc.com',
  'bobcard.co.in',
  'federalbank.co.in',
  'gokiwi.in',
  'scapia.cards',
  'tataneu.com',
  'ixigo.com',
  'getonecard.app',
  'adanione.com',
  'timesblack.com',
];

function isOfficialSource(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return OFFICIAL_DOMAIN_HINTS.some((hint) => host === hint.replace(/^\./, '') || host.endsWith(hint));
  } catch {
    return false;
  }
}

function stripBankPrefix(bank, name) {
  const b = (bank || '').trim();
  const n = (name || '').trim();
  if (b && n.toLowerCase().startsWith(b.toLowerCase() + ' ')) {
    return n.slice(b.length).trim();
  }
  return n;
}

function normalizeAccess(raw) {
  const obj = raw && typeof raw === 'object' ? raw : {};
  const available = Boolean(obj.available);
  const rawSpend = obj.spendCondition && typeof obj.spendCondition === 'object' ? obj.spendCondition : {};
  const required = Boolean(available && rawSpend.required);
  const out = {
    available,
    visitsLabel: typeof obj.visitsLabel === 'string' && obj.visitsLabel.trim() ? obj.visitsLabel.trim() : (available ? 'Included' : 'Not included'),
    spendCondition: { required },
  };
  if (typeof obj.network === 'string' && obj.network.trim()) out.network = obj.network.trim();
  if (typeof obj.accessMethod === 'string' && obj.accessMethod.trim()) out.accessMethod = obj.accessMethod.trim();
  if (typeof obj.guestAccess === 'string' && obj.guestAccess.trim()) out.guestAccess = obj.guestAccess.trim();
  if (typeof obj.notes === 'string' && obj.notes.trim()) out.notes = obj.notes.trim();
  if (required && typeof rawSpend.amountInr === 'number') out.spendCondition.amountInr = rawSpend.amountInr;
  if (required && typeof rawSpend.periodLabel === 'string' && rawSpend.periodLabel.trim()) out.spendCondition.periodLabel = rawSpend.periodLabel.trim();
  if (typeof rawSpend.waiverNote === 'string' && rawSpend.waiverNote.trim()) out.spendCondition.waiverNote = rawSpend.waiverNote.trim();
  if (typeof rawSpend.exclusions === 'string' && rawSpend.exclusions.trim()) out.spendCondition.exclusions = rawSpend.exclusions.trim();
  return out;
}

async function handleLookup(request, env) {
  if (request.method !== 'POST') {
    return json({ configured: Boolean(env.TAVILY_API_KEY || env.GEMINI_API_KEY), error: 'Method not allowed' }, 405);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ configured: Boolean(env.TAVILY_API_KEY || env.GEMINI_API_KEY), error: 'Invalid JSON body' }, 400);
  }

  const cardName = (body && typeof body.cardName === 'string' ? body.cardName : '').trim();
  const configured = Boolean(env.TAVILY_API_KEY || env.GEMINI_API_KEY);
  if (cardName.length < 2 || cardName.length > 120) {
    return json({ configured, error: 'Enter a card name between 2 and 120 characters.' }, 400);
  }
  if (!configured) {
    return json({ configured: false, error: 'Live web lookup is not configured. Add TAVILY_API_KEY as a Worker secret to enable it.' }, 503);
  }

  const today = new Date().toISOString().slice(0, 10);

  if (env.TAVILY_API_KEY) {
    try {
      const tResp = await fetch('https://api.tavily.com/search', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + env.TAVILY_API_KEY,
        },
        body: JSON.stringify({
          query: cardName + ' credit card India airport railway lounge access spend criteria 2026',
          search_depth: 'advanced',
          chunks_per_source: 2,
          max_results: 8,
          include_answer: false,
          include_published_date: true,
          exclude_domains: EXCLUDED_DOMAINS,
          country: 'india',
        }),
      });
      const tavily = await tResp.json();
      if (!tResp.ok) {
        const msg = typeof tavily.detail === 'string' ? tavily.detail : (tavily.detail && tavily.detail.error);
        return json({ configured: true, error: msg || 'Tavily search request failed.' }, 502);
      }

      const rankedResults = [...(tavily.results || [])].sort((a, b) => {
        const aOff = a.url && isOfficialSource(a.url) ? 1 : 0;
        const bOff = b.url && isOfficialSource(b.url) ? 1 : 0;
        return bOff - aOff;
      });

      const dedup = new Map();
      for (const r of rankedResults) {
        const u = (r && typeof r.url === 'string' ? r.url : '').trim();
        if ((u.startsWith('https://') || u.startsWith('http://')) && !dedup.has(u) && dedup.size < 5) {
          dedup.set(u, { label: (r.title && r.title.trim()) || u, url: u });
        }
      }
      const sources = Array.from(dedup.values());

      if (env.GEMINI_API_KEY) {
        const contextText = rankedResults
          .slice(0, 6)
          .map((r, i) => {
            const tag = r.url && isOfficialSource(r.url) ? 'OFFICIAL' : 'BLOG';
            const pub = r.published_date ? ' (' + String(r.published_date).slice(0, 10) + ')' : '';
            const snippet = (r.content || '').slice(0, 900);
            return '[' + (i + 1) + ' | ' + tag + pub + '] ' + (r.title || '') + '\nURL: ' + (r.url || '') + '\n' + snippet;
          })
          .join('\n\n');
        const prompt = [
          'Extract the latest verified airport lounge (domestic and international) and railway lounge access rules and spending conditions for the exact Indian credit card: "' + cardName + '".',
          'Today is ' + today + '. Rules:',
          '1. Prioritize [OFFICIAL] issuer pages/MITC PDFs and the MOST RECENT 2025-2026 rules over older blog posts.',
          '2. STRICT VARIANT MATCH: Do NOT copy numbers from a different variant whose name contains extra qualifiers (Gold, First, Plus, Prime, Elite, Metal, Signature, Platinum, Burgundy, Premier) that are NOT in "' + cardName + '".',
          '3. Put ONLY the card name (without repeating the bank name) in "name".',
          '4. For tiered spend milestones (e.g. ₹50k / ₹1L / ₹1.5L) where you must spend to unlock the FIRST visit, set "amountInr" to the MINIMUM spend needed to unlock the first visit and list all tiers in "notes". If the base tier grants complimentary visits starting at ₹0 spend (e.g. "< ₹7.5L" grants 8 visits), set "spendCondition.required": false and list higher tiers in "notes".',
          '5. If "spendCondition.required" is false, omit "amountInr" and "periodLabel".',
          '6. Include important rules in "notes" or "accessMethod" (voucher/QR required, subscription required, effective date, direct swipe discontinued, add-on eligibility) and exclusions in "exclusions".',
          '7. If a lounge type does not exist or was discontinued, set "available": false and "visitsLabel": "Not included" (or "Discontinued").',
          '8. Keep labels short and clean (e.g. visitsLabel: "3 / quarter", "6 / year", "Unlimited", "Not included"; periodLabel: "prev. calendar quarter", "prev. calendar month"). ALWAYS include "visitsLabel" and "spendCondition": { "required": false } on all 3 sections.',
          'Sources:\n' + contextText,
          '9. Return ONLY {"insufficientSources": true, "reason": "<short reason>"} if the sources are only about a DIFFERENT sibling variant (e.g. only Regalia Gold when asked for Regalia) or unrelated cards and do NOT confirm whether "' + cardName + '" has lounge access. NEVER copy lounge visits/spend rules from a generic bank listicle ("Best X Bank cards...") unless the snippet explicitly names "' + cardName + '" next to those exact numbers. If sources explicitly state that "' + cardName + '" does NOT offer lounge access, return normal JSON with "available": false and "visitsLabel": "Not included".',
          'Return ONLY valid JSON: { bank, name, network, annualFeeInr?, annualFeeNote?, domesticAirport: { available, visitsLabel, network?, accessMethod?, spendCondition: { required, amountInr?, periodLabel?, waiverNote?, exclusions? }, guestAccess?, notes? }, internationalAirport: { ... }, railway: { ... } } OR { insufficientSources: true, reason }',
        ].join('\n\n');

        const models = ['gemini-3.8-flash', 'gemini-3.5-flash-lite'];
        let lastErr = '';
        for (let attempt = 0; attempt < models.length; attempt++) {
          const model = models[attempt];
          if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 450));
          try {
            const gResp = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent?key=' + encodeURIComponent(env.GEMINI_API_KEY), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              signal: AbortSignal.timeout(model === 'gemini-3.8-flash' ? 12000 : 15000),
              body: JSON.stringify({
                contents: [{ parts: [{ text: prompt }] }],
                generationConfig: {
                  temperature: 0,
                  responseMimeType: 'application/json',
                  ...(model === 'gemini-3.8-flash' ? { thinkingConfig: { thinkingLevel: 'low' } } : {}),
                },
              }),
            });
            if (!gResp.ok) {
              const errBody = await gResp.json().catch(() => ({}));
              lastErr = (errBody && errBody.error && errBody.error.message) || ('Gemini HTTP ' + gResp.status);
              if (gResp.status === 404 || gResp.status === 429 || gResp.status >= 500) continue;
              break;
            }
            const gPayload = await gResp.json();
            const candidate = gPayload.candidates && gPayload.candidates[0];
            const text = (candidate && candidate.content && candidate.content.parts ? candidate.content.parts : []).map((p) => p.text || '').join('');
            const parsed = JSON.parse(extractJsonObject(text));
            if (parsed && parsed.insufficientSources) {
              return json({ configured: true, error: (typeof parsed.reason === 'string' && parsed.reason.trim()) || 'Live sources did not cover this exact card variant. Existing data was kept.' }, 422);
            }
            if (parsed.bank && parsed.name && parsed.domesticAirport && parsed.internationalAirport && parsed.railway) {
              const cleanBank = parsed.bank.trim();
              const cleanName = stripBankPrefix(cleanBank, parsed.name);
              return json({
                configured: true,
                card: {
                  id: 'live-' + slugify(cleanBank + '-' + cleanName),
                  bank: cleanBank,
                  name: cleanName,
                  aliases: [cardName.toLowerCase()],
                  network: Array.isArray(parsed.network) ? parsed.network : [],
                  ...(typeof parsed.annualFeeInr === 'number' && parsed.annualFeeInr >= 0 ? { annualFeeInr: Math.round(parsed.annualFeeInr) } : {}),
                  ...(typeof parsed.annualFeeNote === 'string' && parsed.annualFeeNote.trim() ? { annualFeeNote: parsed.annualFeeNote.trim() } : {}),
                  domesticAirport: normalizeAccess(parsed.domesticAirport),
                  internationalAirport: normalizeAccess(parsed.internationalAirport),
                  railway: normalizeAccess(parsed.railway),
                  lastVerified: today,
                  sourceUrls: sources,
                  verificationType: 'live_web',
                },
              });
            }
            lastErr = 'Incomplete structured response from Gemini.';
          } catch (err) {
            lastErr = (err && err.message) || 'Gemini parse failed.';
          }
        }
        return json({ configured: true, error: lastErr || 'Could not extract structured lounge rules for that card.' }, 502);
      }

      const fallbackSummary = rankedResults.map((r) => (r.content || '').trim()).filter(Boolean).slice(0, 2).join(' ').slice(0, 420) ||
        'Review the linked sources below for current lounge and spend rules.';

      return json({
        configured: true,
        card: {
          id: 'live-' + slugify(cardName),
          bank: 'Web lookup',
          name: cardName,
          aliases: [cardName.toLowerCase()],
          network: [],
          domesticAirport: {
            available: true,
            visitsLabel: 'See summary',
            spendCondition: { required: false },
            notes: fallbackSummary,
          },
          internationalAirport: {
            available: false,
            visitsLabel: 'Check sources',
            spendCondition: { required: false },
          },
          railway: {
            available: false,
            visitsLabel: 'Check sources',
            spendCondition: { required: false },
          },
          lastVerified: today,
          sourceUrls: sources,
          verificationType: 'live_web',
        },
      });
    } catch (err) {
      return json({ configured: true, error: err && err.message ? err.message : 'Tavily lookup failed.' }, 502);
    }
  }

  return json({ configured: true, error: 'TAVILY_API_KEY is required for live web search.' }, 503);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/auth/me') return handleAuthMe(request, env);
    if (url.pathname === '/api/auth/connect') return handleAuthConnect(request, env, url);
    if (url.pathname === '/api/auth/password') return handleAuthPassword(request, env, url);
    if (url.pathname === '/api/auth/logout') return handleAuthLogout(request, env, url);
    if (url.pathname === '/api/wallet') return handleWallet(request, env, url);
    if (url.pathname === '/api/lookup') return handleLookup(request, env);
    return env.ASSETS.fetch(request);
  },
};
