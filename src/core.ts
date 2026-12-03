// Core CFPB Consumer Complaint Database API logic shared by stdio and Cloudflare Worker entries.
import type { FetchText } from './types.js';

export const REPO = 'cfpb-consumer-complaints-mcp';
export const BASE_URL = 'https://www.consumerfinance.gov/data-research/consumer-complaints/search/api/v1';
export const BUNDLE_URL = `https://mcp.zovo.one/buy/bundle?src=gh.${REPO}`;
export const CHECK_URL = 'https://www.mcpstamp.com/check/';
export const SERVICES_URL = 'https://www.mcpstamp.com/services/#audit';
export const FREE_SERVERS_URL = 'https://www.mcpstamp.com/free-servers/';

export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InputError';
  }
}

interface CfpbHit {
  _id?: string;
  _score?: number;
  _source?: Record<string, unknown>;
}

interface CfpbBucket {
  key?: string;
  doc_count?: number;
}

interface CfpbResponse {
  hits?: {
    total?: { value?: number } | number;
    hits?: CfpbHit[];
  };
  aggregations?: Record<string, Record<string, { buckets?: CfpbBucket[] }>>;
}

function clampSize(size: number | undefined, def = 10, max = 50): number {
  const n = size ?? def;
  if (!Number.isInteger(n) || n < 0 || n > max) {
    throw new InputError(`limit must be an integer between 0 and ${max}.`);
  }
  return n;
}

function validateDate(d: string | undefined, label: string): string | undefined {
  if (!d) return undefined;
  const s = d.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new InputError(`${label} must be in YYYY-MM-DD format.`);
  return s;
}

function validateState(state: string | undefined): string | undefined {
  if (!state) return undefined;
  const s = state.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(s)) throw new InputError('state must be a 2-letter U.S. state or territory code (e.g. "CA", "NY").');
  return s;
}

function getTotal(res: CfpbResponse): number {
  const t = res.hits?.total;
  if (typeof t === 'number') return t;
  return t?.value ?? (res.hits?.hits?.length ?? 0);
}

function formatComplaint(hit: CfpbHit, includeFullNarrative = false) {
  const s = hit._source ?? {};
  const narrative = typeof s.complaint_what_happened === 'string' ? s.complaint_what_happened : '';
  const clipped =
    includeFullNarrative || narrative.length <= 500
      ? narrative || null
      : `${narrative.slice(0, 500)}...`;
  return {
    complaint_id: String(s.complaint_id ?? hit._id ?? ''),
    date_received: s.date_received ?? null,
    date_sent_to_company: s.date_sent_to_company ?? null,
    company: s.company ?? null,
    product: s.product ?? null,
    sub_product: s.sub_product ?? null,
    issue: s.issue ?? null,
    sub_issue: s.sub_issue ?? null,
    state: s.state ?? null,
    zip_code: s.zip_code ?? null,
    submitted_via: s.submitted_via ?? null,
    company_response: s.company_response ?? null,
    company_public_response: s.company_public_response ?? null,
    timely: s.timely ?? null,
    consumer_disputed: s.consumer_disputed ?? null,
    tags: s.tags ?? null,
    has_narrative: Boolean(s.has_narrative),
    narrative: clipped,
  };
}

function extractBuckets(res: CfpbResponse, aggName: string, limit = 10): Array<{ key: string; count: number }> {
  const agg = res.aggregations?.[aggName];
  if (!agg) return [];
  const inner = agg[aggName] ?? Object.values(agg).find((v) => Array.isArray(v?.buckets));
  const buckets = inner?.buckets ?? [];
  return buckets.slice(0, limit).map((b) => ({
    key: String(b.key ?? ''),
    count: Number(b.doc_count ?? 0),
  }));
}

async function fetchCfpb(fetchText: FetchText, path: string, params?: Record<string, string | number | undefined>, cacheTtl = 1800): Promise<CfpbResponse> {
  const qs = new URLSearchParams();
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '') qs.set(k, String(v));
    }
  }
  const queryStr = qs.toString();
  const url = `${BASE_URL}${path}${queryStr ? `?${queryStr}` : ''}`;
  const raw = await fetchText(url, { cacheTtl });
  try {
    return JSON.parse(raw) as CfpbResponse;
  } catch {
    throw new Error('upstream CFPB API returned invalid JSON');
  }
}

export interface SearchComplaintsArgs {
  query?: string;
  company?: string;
  product?: string;
  state?: string;
  date_received_min?: string;
  date_received_max?: string;
  has_narrative?: boolean;
  sort?: 'created_date_desc' | 'created_date_asc' | 'relevance_desc';
  limit?: number;
}

export async function searchComplaints(fetchText: FetchText, args: SearchComplaintsArgs = {}) {
  const size = clampSize(args.limit, 10, 50);
  const state = validateState(args.state);
  const minDate = validateDate(args.date_received_min, 'date_received_min');
  const maxDate = validateDate(args.date_received_max, 'date_received_max');

  const res = await fetchCfpb(fetchText, '/', {
    search_term: args.query?.trim() || undefined,
    company: args.company?.trim() || undefined,
    product: args.product?.trim() || undefined,
    state,
    date_received_min: minDate,
    date_received_max: maxDate,
    has_narrative: args.has_narrative === undefined ? undefined : String(args.has_narrative),
    sort: args.sort ?? 'created_date_desc',
    size,
    no_aggs: 'true',
  });

  const total = getTotal(res);
  const complaints = (res.hits?.hits ?? []).map((h) => formatComplaint(h, false));
  const summary =
    complaints.length === 0
      ? 'No CFPB consumer complaints matched the given filters.'
      : `Found ${total.toLocaleString('en-US')} CFPB complaints (showing ${complaints.length}). Top result: #${complaints[0].complaint_id} against ${complaints[0].company} (${complaints[0].product}, ${complaints[0].date_received}).`;

  return {
    summary,
    source: 'CFPB Consumer Complaint Database API (consumerfinance.gov)',
    total_matches: total,
    returned: complaints.length,
    complaints,
  };
}

export interface GetCompanyComplaintsArgs {
  company: string;
  product?: string;
  state?: string;
  date_received_min?: string;
  limit?: number;
}

export async function getCompanyComplaints(fetchText: FetchText, args: GetCompanyComplaintsArgs) {
  const company = args.company?.trim();
  if (!company) throw new InputError('company name is required (e.g. "EQUIFAX, INC.", "WELLS FARGO & COMPANY").');
  const size = clampSize(args.limit, 10, 50);
  const state = validateState(args.state);
  const minDate = validateDate(args.date_received_min, 'date_received_min');

  const res = await fetchCfpb(fetchText, '/', {
    company,
    product: args.product?.trim() || undefined,
    state,
    date_received_min: minDate,
    sort: 'created_date_desc',
    size,
  });

  const total = getTotal(res);
  const complaints = (res.hits?.hits ?? []).map((h) => formatComplaint(h, false));
  const topProducts = extractBuckets(res, 'product', 5);
  const topIssues = extractBuckets(res, 'issue', 5);
  const timely = extractBuckets(res, 'timely', 5);

  const summary =
    total === 0
      ? `No CFPB complaints found for company "${company}". Try exact uppercase CFPB company naming or search_complaints with query.`
      : `Found ${total.toLocaleString('en-US')} CFPB complaints for ${company} (showing ${complaints.length}). Top product: ${topProducts[0]?.key ?? 'n/a'} (${topProducts[0]?.count ?? 0}).`;

  return {
    summary,
    source: 'CFPB Consumer Complaint Database API (consumerfinance.gov)',
    company,
    total_matches: total,
    returned: complaints.length,
    top_products: topProducts,
    top_issues: topIssues,
    timely_response_breakdown: timely,
    complaints,
  };
}

export interface GetComplaintTrendsArgs {
  query?: string;
  company?: string;
  product?: string;
  state?: string;
  date_received_min?: string;
  date_received_max?: string;
}

export async function getComplaintTrends(fetchText: FetchText, args: GetComplaintTrendsArgs = {}) {
  const state = validateState(args.state);
  const minDate = validateDate(args.date_received_min, 'date_received_min');
  const maxDate = validateDate(args.date_received_max, 'date_received_max');

  const res = await fetchCfpb(fetchText, '/', {
    search_term: args.query?.trim() || undefined,
    company: args.company?.trim() || undefined,
    product: args.product?.trim() || undefined,
    state,
    date_received_min: minDate,
    date_received_max: maxDate,
    size: 0,
  });

  const total = getTotal(res);
  const products = extractBuckets(res, 'product', 10);
  const issues = extractBuckets(res, 'issue', 10);
  const companies = extractBuckets(res, 'company', 10);
  const responses = extractBuckets(res, 'company_response', 10);
  const timely = extractBuckets(res, 'timely', 5);
  const channels = extractBuckets(res, 'submitted_via', 6);

  const summary =
    total === 0
      ? 'No CFPB complaints matched for trend aggregation.'
      : `Aggregated ${total.toLocaleString('en-US')} CFPB complaints. Top product: ${products[0]?.key ?? 'n/a'} (${products[0]?.count ?? 0}); top company: ${companies[0]?.key ?? 'n/a'} (${companies[0]?.count ?? 0}).`;

  return {
    summary,
    source: 'CFPB Consumer Complaint Database API (consumerfinance.gov)',
    total_complaints: total,
    by_product: products,
    by_issue: issues,
    by_company: companies,
    by_company_response: responses,
    by_timely: timely,
    by_channel: channels,
  };
}

export interface GetComplaintByIdArgs {
  complaint_id: number | string;
}

export async function getComplaintById(fetchText: FetchText, args: GetComplaintByIdArgs) {
  const id = String(args.complaint_id ?? '').trim();
  if (!/^\d{1,12}$/.test(id)) throw new InputError('complaint_id must be a numeric CFPB complaint ID.');

  const res = await fetchCfpb(fetchText, `/${id}`, undefined, 3600);
  const hit = res.hits?.hits?.[0];
  if (!hit) {
    throw new InputError(`No CFPB complaint found with ID ${id}.`);
  }
  const complaint = formatComplaint(hit, true);
  const summary = `CFPB complaint #${complaint.complaint_id}: ${complaint.company} (${complaint.product} / ${complaint.issue}, received ${complaint.date_received}, state ${complaint.state ?? 'n/a'}).`;

  return {
    summary,
    source: 'CFPB Consumer Complaint Database API (consumerfinance.gov)',
    complaint,
  };
}

export interface SearchByProductStateArgs {
  product: string;
  state: string;
  issue?: string;
  date_received_min?: string;
  limit?: number;
}

export async function searchByProductState(fetchText: FetchText, args: SearchByProductStateArgs) {
  const product = args.product?.trim();
  if (!product) throw new InputError('product is required (e.g. "Mortgage", "Credit card", "Debt collection").');
  const state = validateState(args.state);
  if (!state) throw new InputError('state is required (2-letter U.S. state code, e.g. "CA", "TX").');
  const size = clampSize(args.limit, 10, 50);
  const minDate = validateDate(args.date_received_min, 'date_received_min');

  const res = await fetchCfpb(fetchText, '/', {
    product,
    state,
    issue: args.issue?.trim() || undefined,
    date_received_min: minDate,
    sort: 'created_date_desc',
    size,
  });

  const total = getTotal(res);
  const complaints = (res.hits?.hits ?? []).map((h) => formatComplaint(h, false));
  const topCompanies = extractBuckets(res, 'company', 5);
  const topIssues = extractBuckets(res, 'issue', 5);

  const summary =
    total === 0
      ? `No CFPB complaints found for product "${product}" in state ${state}.`
      : `Found ${total.toLocaleString('en-US')} CFPB complaints for "${product}" in ${state} (showing ${complaints.length}). Top company: ${topCompanies[0]?.key ?? 'n/a'} (${topCompanies[0]?.count ?? 0}).`;

  return {
    summary,
    source: 'CFPB Consumer Complaint Database API (consumerfinance.gov)',
    product,
    state,
    total_matches: total,
    returned: complaints.length,
    top_companies: topCompanies,
    top_issues: topIssues,
    complaints,
  };
}
