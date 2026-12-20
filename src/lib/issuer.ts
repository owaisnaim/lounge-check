interface IssuerStyle {
  code: string;
  bg: string;
  fg: string;
}

const ISSUER_STYLES: Record<string, IssuerStyle> = {
  'HDFC Bank': { code: 'HD', bg: 'bg-slate-900', fg: 'text-white' },
  'ICICI Bank': { code: 'IC', bg: 'bg-orange-950/90', fg: 'text-orange-50' },
  'Axis Bank': { code: 'AX', bg: 'bg-rose-950/90', fg: 'text-rose-50' },
  'SBI Card': { code: 'SB', bg: 'bg-sky-950/90', fg: 'text-sky-50' },
  'IDFC FIRST Bank': { code: 'ID', bg: 'bg-red-950/90', fg: 'text-red-50' },
  'AU Small Finance Bank': { code: 'AU', bg: 'bg-zinc-800', fg: 'text-zinc-50' },
  'Kotak Mahindra Bank': { code: 'KM', bg: 'bg-stone-800', fg: 'text-stone-50' },
  'IndusInd Bank': { code: 'IN', bg: 'bg-amber-950/90', fg: 'text-amber-50' },
  'Federal Bank / Scapia': { code: 'SP', bg: 'bg-neutral-900', fg: 'text-neutral-50' },
  'Federal Bank': { code: 'FB', bg: 'bg-teal-950/90', fg: 'text-teal-50' },
  'YES Bank': { code: 'YB', bg: 'bg-blue-950/90', fg: 'text-blue-50' },
  'American Express': { code: 'AE', bg: 'bg-sky-900', fg: 'text-white' },
  'HSBC India': { code: 'HS', bg: 'bg-stone-900', fg: 'text-stone-50' },
  'RBL Bank': { code: 'RB', bg: 'bg-slate-800', fg: 'text-slate-50' },
  'Standard Chartered': { code: 'SC', bg: 'bg-emerald-950/90', fg: 'text-emerald-50' },
  BOBCARD: { code: 'BB', bg: 'bg-orange-900/90', fg: 'text-orange-50' },
  'Punjab National Bank': { code: 'PN', bg: 'bg-rose-900/90', fg: 'text-amber-50' },
  'Canara Bank': { code: 'CB', bg: 'bg-sky-700', fg: 'text-white' },
  'Union Bank of India': { code: 'UB', bg: 'bg-blue-900', fg: 'text-rose-100' },
  'Bank of India': { code: 'BI', bg: 'bg-blue-800', fg: 'text-amber-100' },
  'Indian Bank': { code: 'IB', bg: 'bg-blue-900', fg: 'text-yellow-100' },
  'Central Bank of India': { code: 'CI', bg: 'bg-sky-900', fg: 'text-rose-100' },
  'Indian Overseas Bank': { code: 'IO', bg: 'bg-blue-950', fg: 'text-sky-100' },
  'UCO Bank': { code: 'UC', bg: 'bg-sky-800', fg: 'text-yellow-100' },
  'Bank of Maharashtra': { code: 'BM', bg: 'bg-sky-700', fg: 'text-white' },
  'Punjab & Sind Bank': { code: 'PS', bg: 'bg-emerald-900', fg: 'text-amber-100' },
  'CSB Bank': { code: 'CS', bg: 'bg-blue-900/90', fg: 'text-blue-50' },
  'slice SFB': { code: 'SL', bg: 'bg-purple-800', fg: 'text-purple-50' },
  OneCard: { code: 'OC', bg: 'bg-zinc-900', fg: 'text-zinc-50' },
};

export function getIssuerStyle(bank: string): IssuerStyle {
  const exact = ISSUER_STYLES[bank];
  if (exact) return exact;
  const words = bank.trim().split(/\s+/).filter(Boolean);
  const code =
    words.length >= 2
      ? `${words[0][0]}${words[1][0]}`.toUpperCase()
      : bank.slice(0, 2).toUpperCase() || 'CC';
  return { code, bg: 'bg-stone-200', fg: 'text-stone-700' };
}
