import type { CreditCardRecord, LookupApiResponse } from '../src/types/card';

declare const process: {
  env: Record<string, string | undefined>;
};

interface LookupResult {
  status: number;
  body: LookupApiResponse;
}

interface GeminiGroundingChunk {
  web?: {
    uri?: string;
    title?: string;
  };
}

interface GeminiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
    groundingMetadata?: {
      groundingChunks?: GeminiGroundingChunk[];
    };
  }>;
  error?: { message?: string };
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function extractJsonObject(raw: string): string {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) return fenced[1].trim();
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start !== -1 && end > start) return raw.slice(start, end + 1);
  return raw.trim();
}

interface TavilySearchResult {
  title?: string;
  url?: string;
  content?: string;
  published_date?: string;
}

interface TavilySearchResponse {
  answer?: string;
  results?: TavilySearchResult[];
  detail?: { error?: string } | string;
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

function isOfficialSource(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return OFFICIAL_DOMAIN_HINTS.some((hint) => host === hint.replace(/^\./, '') || host.endsWith(hint));
  } catch {
    return false;
  }
}

function stripBankPrefix(bank: string, name: string): string {
  const b = bank.trim();
  const n = name.trim();
  if (b && n.toLowerCase().startsWith(b.toLowerCase() + ' ')) {
    return n.slice(b.length).trim();
  }
  return n;
}

function normalizeAccess(raw: unknown): CreditCardRecord['domesticAirport'] {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const available = Boolean(obj.available);
  const rawSpend = (obj.spendCondition && typeof obj.spendCondition === 'object'
    ? obj.spendCondition
    : {}) as Record<string, unknown>;
  const required = Boolean(available && rawSpend.required);
  return {
    available,
    visitsLabel:
      typeof obj.visitsLabel === 'string' && obj.visitsLabel.trim()
        ? obj.visitsLabel.trim()
        : available
          ? 'Included'
          : 'Not included',
    ...(typeof obj.network === 'string' && obj.network.trim() ? { network: obj.network.trim() } : {}),
    ...(typeof obj.accessMethod === 'string' && obj.accessMethod.trim()
      ? { accessMethod: obj.accessMethod.trim() }
      : {}),
    ...(typeof obj.guestAccess === 'string' && obj.guestAccess.trim()
      ? { guestAccess: obj.guestAccess.trim() }
      : {}),
    ...(typeof obj.notes === 'string' && obj.notes.trim() ? { notes: obj.notes.trim() } : {}),
    spendCondition: {
      required,
      ...(required && typeof rawSpend.amountInr === 'number' ? { amountInr: rawSpend.amountInr } : {}),
      ...(required && typeof rawSpend.periodLabel === 'string' && rawSpend.periodLabel.trim()
        ? { periodLabel: rawSpend.periodLabel.trim() }
        : {}),
      ...(typeof rawSpend.waiverNote === 'string' && rawSpend.waiverNote.trim()
        ? { waiverNote: rawSpend.waiverNote.trim() }
        : {}),
      ...(typeof rawSpend.exclusions === 'string' && rawSpend.exclusions.trim()
        ? { exclusions: rawSpend.exclusions.trim() }
        : {}),
    },
  };
}

function buildFallbackFromTavily(
  cardName: string,
  today: string,
  tavily: TavilySearchResponse,
  sources: Array<{ label: string; url: string }>,
): CreditCardRecord {
  const summary =
    tavily.answer?.trim() ||
    tavily.results
      ?.map((r) => r.content?.trim())
      .filter(Boolean)
      .slice(0, 2)
      .join(' ')
      .slice(0, 420) ||
    'Review the linked sources below for current lounge and spend rules.';

  return {
    id: `live-${slugify(cardName)}`,
    bank: 'Web lookup',
    name: cardName,
    aliases: [cardName.toLowerCase()],
    network: [],
    domesticAirport: {
      available: true,
      visitsLabel: 'See summary',
      spendCondition: { required: false },
      notes: summary,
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
  };
}

export async function lookupCreditCard(
  rawCardName: string,
  apiKey?: string,
  tavilyApiKey?: string,
): Promise<LookupResult> {
  const cardName = rawCardName.trim();
  const configured = Boolean(apiKey || tavilyApiKey);
  if (cardName.length < 2 || cardName.length > 120) {
    return {
      status: 400,
      body: { configured, error: 'Enter a card name between 2 and 120 characters.' },
    };
  }

  if (!configured) {
    return {
      status: 503,
      body: {
        configured: false,
        error: 'Live web lookup is not configured. Set TAVILY_API_KEY (and optionally GEMINI_API_KEY) to enable it.',
      },
    };
  }

  const today = new Date().toISOString().slice(0, 10);

  // Preferred path: Tavily web search -> optional plain Gemini JSON structuring (works with zero billing)
  if (tavilyApiKey) {
    try {
      const tResp = await fetch('https://api.tavily.com/search', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${tavilyApiKey}`,
        },
        body: JSON.stringify({
          query: `${cardName} credit card India airport railway lounge access spend criteria 2026`,
          search_depth: 'advanced',
          chunks_per_source: 2,
          max_results: 8,
          include_answer: false,
          include_published_date: true,
          exclude_domains: EXCLUDED_DOMAINS,
          country: 'india',
        }),
      });
      const tavily = (await tResp.json()) as TavilySearchResponse;
      if (!tResp.ok) {
        const msg = typeof tavily.detail === 'string' ? tavily.detail : tavily.detail?.error;
        return {
          status: 502,
          body: { configured: true, error: msg || 'Tavily search request failed.' },
        };
      }

      // Rank official bank / issuer sources ahead of third-party blogs
      const rankedResults = [...(tavily.results ?? [])].sort((a, b) => {
        const aOff = a.url && isOfficialSource(a.url) ? 1 : 0;
        const bOff = b.url && isOfficialSource(b.url) ? 1 : 0;
        return bOff - aOff;
      });

      const dedupedSources = new Map<string, { label: string; url: string }>();
      for (const r of rankedResults) {
        const url = r.url?.trim() || '';
        if ((url.startsWith('https://') || url.startsWith('http://')) && !dedupedSources.has(url) && dedupedSources.size < 5) {
          dedupedSources.set(url, { label: r.title?.trim() || url, url });
        }
      }
      const sources = Array.from(dedupedSources.values());

      if (apiKey) {
        const contextText = rankedResults
          .slice(0, 6)
          .map((r, i) => {
            const tag = r.url && isOfficialSource(r.url) ? 'OFFICIAL' : 'BLOG';
            const pub = r.published_date ? ` (${r.published_date.slice(0, 10)})` : '';
            const snippet = (r.content ?? '').slice(0, 900);
            return `[${i + 1} | ${tag}${pub}] ${r.title ?? ''}\nURL: ${r.url ?? ''}\n${snippet}`;
          })
          .join('\n\n');
        const prompt = [
          `Extract the latest verified airport lounge (domestic and international) and railway lounge access rules and spending conditions for the exact Indian credit card: "${cardName}".`,
          `Today's date is ${today}. Rules:`,
          `1. Prioritize [OFFICIAL] issuer pages/MITC PDFs and the MOST RECENT 2025-2026 rules over older blog posts.`,
          `2. STRICT VARIANT MATCH: Do NOT copy numbers from a different variant whose name contains extra qualifiers (Gold, First, Plus, Prime, Elite, Metal, Signature, Platinum, Burgundy, Premier) that are NOT in "${cardName}".`,
          `3. Put ONLY the card name (without repeating the bank name) in "name".`,
          `4. For tiered spend milestones (e.g. ₹50k / ₹1L / ₹1.5L) where you must spend to unlock the FIRST visit, set "amountInr" to the MINIMUM spend needed to unlock the first visit and list all tiers in "notes". If the base tier grants complimentary visits starting at ₹0 spend (e.g. "< ₹7.5L" grants 8 visits), set "spendCondition.required": false and list higher tiers in "notes".`,
          `5. If "spendCondition.required" is false, omit "amountInr" and "periodLabel".`,
          `6. Include important rules in "notes" or "accessMethod" (voucher/QR required, subscription required, effective date, direct swipe discontinued, add-on eligibility) and exclusions in "exclusions".`,
          `7. If a lounge type does not exist or was discontinued, set "available": false and "visitsLabel": "Not included" (or "Discontinued").`,
          `8. Keep labels short and clean (e.g. visitsLabel: "3 / quarter", "6 / year", "Unlimited", "Not included"; periodLabel: "prev. calendar quarter", "prev. calendar month"). ALWAYS include "visitsLabel" and "spendCondition": { "required": false } on all 3 sections.`,
          `9. Return ONLY {"insufficientSources": true, "reason": "<short reason>"} if the sources are only about a DIFFERENT sibling variant (e.g. only Regalia Gold when asked for Regalia) or unrelated cards and do NOT confirm whether "${cardName}" has lounge access. NEVER copy lounge visits/spend rules from a generic bank listicle ("Best X Bank cards...") unless the snippet explicitly names "${cardName}" next to those exact numbers. If sources explicitly state that "${cardName}" does NOT offer lounge access, return normal JSON with "available": false and "visitsLabel": "Not included".`,
          `Sources:\n${contextText}`,
          `Return ONLY valid JSON: { bank, name, network, annualFeeInr?, annualFeeNote?, domesticAirport: { available, visitsLabel, network?, accessMethod?, spendCondition: { required, amountInr?, periodLabel?, waiverNote?, exclusions? }, guestAccess?, notes? }, internationalAirport: { ... }, railway: { ... } } OR { insufficientSources: true, reason }`,
        ].join('\n\n');

        const models = ['gemini-3.8-flash', 'gemini-3.5-flash-lite'];
        let lastErr = '';
        for (let attempt = 0; attempt < models.length; attempt += 1) {
          const model = models[attempt];
          if (attempt > 0) {
            await new Promise((resolve) => setTimeout(resolve, 450));
          }
          try {
            const gResp = await fetch(
              `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                signal: AbortSignal.timeout(model === 'gemini-3.8-flash' ? 12000 : 15000),
                body: JSON.stringify({
                  contents: [{ parts: [{ text: prompt }] }],
                  generationConfig: {
                    temperature: 0,
                    responseMimeType: 'application/json',
                    ...(model === 'gemini-3.8-flash'
                      ? { thinkingConfig: { thinkingLevel: 'low' } }
                      : {}),
                  },
                }),
              },
            );
            if (!gResp.ok) {
              const errBody = (await gResp.json().catch(() => ({}))) as GeminiResponse;
              lastErr = errBody.error?.message || `Gemini HTTP ${gResp.status}`;
              if (gResp.status === 404 || gResp.status === 429 || gResp.status >= 500) continue;
              break;
            }
            const gPayload = (await gResp.json()) as GeminiResponse;
            const text = gPayload.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
            const parsed = JSON.parse(extractJsonObject(text)) as Partial<CreditCardRecord> & {
              insufficientSources?: boolean;
              reason?: string;
            };
            if (parsed.insufficientSources) {
              return {
                status: 422,
                body: {
                  configured: true,
                  error:
                    (typeof parsed.reason === 'string' && parsed.reason.trim()) ||
                    'Live sources did not cover this exact card variant. Existing data was kept.',
                },
              };
            }
            if (parsed.bank && parsed.name && parsed.domesticAirport && parsed.internationalAirport && parsed.railway) {
              const cleanBank = parsed.bank.trim();
              const cleanName = stripBankPrefix(cleanBank, parsed.name);
              return {
                status: 200,
                body: {
                  configured: true,
                  card: {
                    id: `live-${slugify(`${cleanBank}-${cleanName}`)}`,
                    bank: cleanBank,
                    name: cleanName,
                    aliases: [cardName.toLowerCase()],
                    network: Array.isArray(parsed.network) ? parsed.network.filter((n): n is string => typeof n === 'string') : [],
                    ...(typeof parsed.annualFeeInr === 'number' && parsed.annualFeeInr >= 0
                      ? { annualFeeInr: Math.round(parsed.annualFeeInr) }
                      : {}),
                    ...(typeof parsed.annualFeeNote === 'string' && parsed.annualFeeNote.trim()
                      ? { annualFeeNote: parsed.annualFeeNote.trim() }
                      : {}),
                    domesticAirport: normalizeAccess(parsed.domesticAirport),
                    internationalAirport: normalizeAccess(parsed.internationalAirport),
                    railway: normalizeAccess(parsed.railway),
                    lastVerified: today,
                    sourceUrls: sources,
                    verificationType: 'live_web',
                  },
                },
              };
            }
            lastErr = 'Incomplete structured response from Gemini.';
          } catch (err) {
            lastErr = err instanceof Error ? err.message : 'Gemini parse failed.';
          }
        }
        return {
          status: 502,
          body: {
            configured: true,
            error: lastErr || 'Could not extract structured lounge rules for that card.',
          },
        };
      }

      return {
        status: 200,
        body: {
          configured: true,
          card: buildFallbackFromTavily(cardName, today, tavily, sources),
        },
      };
    } catch (err) {
      return {
        status: 502,
        body: {
          configured: true,
          error: err instanceof Error ? err.message : 'Tavily lookup failed.',
        },
      };
    }
  }
  const prompt = [
    `Find the latest verified airport lounge (domestic and international) and railway lounge access rules and spending conditions for the Indian credit card: "${cardName}".`,
    `Today's date is ${today}. Check official bank pages, MITC PDFs, and recent 2025-2026 policy changes carefully. Do not guess; if a benefit does not exist or is discontinued, set available to false.`,
    `Return ONLY valid JSON matching this exact shape (no markdown commentary):`,
    JSON.stringify({
      bank: 'string (issuer name)',
      name: 'string (official card name)',
      network: ['Visa | Mastercard | RuPay | Amex | Diners'],
      domesticAirport: {
        available: true,
        visitsLabel: 'string e.g. 2 / quarter or Not included',
        network: 'string optional',
        accessMethod: 'string e.g. Direct swipe or Voucher via portal',
        spendCondition: {
          required: true,
          amountInr: 50000,
          periodLabel: 'string e.g. prev. calendar quarter',
          waiverNote: 'string optional',
          exclusions: 'string optional',
        },
        guestAccess: 'string optional',
        notes: 'string optional',
      },
      internationalAirport: {
        available: false,
        visitsLabel: 'Not included',
        spendCondition: { required: false },
      },
      railway: {
        available: false,
        visitsLabel: 'Not included',
        spendCondition: { required: false },
      },
      sourceUrls: [{ label: 'Official bank page', url: 'https://...' }],
    }),
  ].join('\n\n');

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent?key=${encodeURIComponent(apiKey!)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          tools: [{ google_search: {} }],
          generationConfig: {
            temperature: 0.1,
          },
        }),
      },
    );

    const payload = (await response.json()) as GeminiResponse;
    if (!response.ok) {
      return {
        status: 502,
        body: {
          configured: true,
          error: payload.error?.message || 'Upstream search request failed.',
        },
      };
    }

    const candidate = payload.candidates?.[0];
    const text = candidate?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    const jsonStr = extractJsonObject(text);
    const parsed = JSON.parse(jsonStr) as Partial<CreditCardRecord>;

    if (!parsed.bank || !parsed.name || !parsed.domesticAirport || !parsed.internationalAirport || !parsed.railway) {
      return {
        status: 502,
        body: {
          configured: true,
          error: 'Could not extract structured lounge rules for that card.',
        },
      };
    }

    const groundingSources = (candidate?.groundingMetadata?.groundingChunks ?? [])
      .map((chunk) => ({
        label: chunk.web?.title?.trim() || 'Web source',
        url: chunk.web?.uri?.trim() || '',
      }))
      .filter((item) => item.url.startsWith('https://') || item.url.startsWith('http://'));

    const modelSources = Array.isArray(parsed.sourceUrls)
      ? parsed.sourceUrls.filter(
          (item) =>
            item &&
            typeof item.url === 'string' &&
            (item.url.startsWith('https://') || item.url.startsWith('http://')),
        )
      : [];

    const dedupedSources = new Map<string, { label: string; url: string }>();
    for (const s of [...groundingSources, ...modelSources]) {
      if (!dedupedSources.has(s.url) && dedupedSources.size < 5) {
        dedupedSources.set(s.url, { label: s.label || s.url, url: s.url });
      }
    }

    const record: CreditCardRecord = {
      id: `live-${slugify(`${parsed.bank}-${parsed.name}`)}`,
      bank: parsed.bank,
      name: parsed.name,
      aliases: [cardName.toLowerCase()],
      network: Array.isArray(parsed.network) ? parsed.network.filter((n): n is string => typeof n === 'string') : [],
      domesticAirport: parsed.domesticAirport,
      internationalAirport: parsed.internationalAirport,
      railway: parsed.railway,
      lastVerified: today,
      sourceUrls: Array.from(dedupedSources.values()),
      verificationType: 'live_web',
    };

    return {
      status: 200,
      body: { configured: true, card: record },
    };
  } catch (err) {
    return {
      status: 502,
      body: {
        configured: true,
        error: err instanceof Error ? err.message : 'Live lookup failed.',
      },
    };
  }
}

interface ServerlessRequest {
  method?: string;
  body?: { cardName?: string } | string;
}

interface ServerlessResponse {
  status: (code: number) => ServerlessResponse;
  json: (payload: LookupApiResponse) => void;
  setHeader: (name: string, value: string) => void;
}

export default async function handler(req: ServerlessRequest, res: ServerlessResponse) {
  res.setHeader('Content-Type', 'application/json');
  if (req.method !== 'POST') {
    res.status(405).json({ configured: Boolean(process.env.GEMINI_API_KEY), error: 'Method not allowed' });
    return;
  }

  let cardName = '';
  if (typeof req.body === 'string') {
    try {
      cardName = (JSON.parse(req.body) as { cardName?: string }).cardName ?? '';
    } catch {
      res.status(400).json({ configured: Boolean(process.env.GEMINI_API_KEY), error: 'Invalid JSON body' });
      return;
    }
  } else {
    cardName = req.body?.cardName ?? '';
  }

  const result = await lookupCreditCard(cardName, process.env.GEMINI_API_KEY, process.env.TAVILY_API_KEY);
  res.status(result.status).json(result.body);
}
