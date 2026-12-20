export type SpendPeriod =
  | 'calendar_quarter'
  | 'prev_3_months'
  | 'calendar_month'
  | 'billing_cycle'
  | 'annual';

export interface SpendCondition {
  required: boolean;
  amountInr?: number;
  period?: SpendPeriod;
  periodLabel?: string;
  waiverNote?: string;
  exclusions?: string;
}

export interface LoungeAccess {
  available: boolean;
  visitsPerQuarter?: number;
  visitsPerYear?: number;
  unlimited?: boolean;
  visitsLabel: string;
  network?: string;
  accessMethod?: string;
  spendCondition: SpendCondition;
  guestAccess?: string;
  notes?: string;
}

export interface SourceLink {
  label: string;
  url: string;
}

export interface CreditCardRecord {
  id: string;
  bank: string;
  name: string;
  aliases: string[];
  network: string[];
  status?: 'active' | 'discontinued_new';
  annualFeeInr?: number;
  annualFeeNote?: string;
  domesticAirport: LoungeAccess;
  internationalAirport: LoungeAccess;
  railway: LoungeAccess;
  lastVerified: string;
  sourceUrls: SourceLink[];
  verificationType: 'curated' | 'live_web';
}

export interface LookupApiResponse {
  configured: boolean;
  card?: CreditCardRecord;
  error?: string;
}
