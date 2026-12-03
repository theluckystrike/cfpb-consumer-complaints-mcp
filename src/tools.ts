// Tool registry shared by the stdio and Cloudflare Worker entries.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  getCompanyComplaints,
  getComplaintById,
  getComplaintTrends,
  InputError,
  REPO,
  searchByProductState,
  searchComplaints,
} from './core.js';
import type { FetchText } from './types.js';

export const VERSION = '1.0.0';

export const META = {
  alias: 'cfpb-consumer-complaints',
  metaDescription:
    'Live CFPB Consumer Complaint Database MCP server for searching financial complaints, company profiles, aggregate trends, complaint details by ID, and product/state filtering.',
  intro:
    'Live U.S. consumer financial complaints, company compliance breakdowns, aggregate complaint trends, full complaint records by ID, and product/state analytics read directly from the official CFPB Consumer Complaint Database API.',
};

export const TOOL_INFO = [
  {
    name: 'search_complaints',
    blurb: 'Full-text search across CFPB consumer financial complaints with company, product, state, narrative, and date filters.',
  },
  {
    name: 'get_company_complaints',
    blurb: 'Pull recent CFPB complaints plus top product, issue, and timely-response breakdowns for a specific financial institution.',
  },
  {
    name: 'get_complaint_trends',
    blurb: 'Retrieve aggregate CFPB complaint counts by product, issue, company, response outcome, and submission channel.',
  },
  {
    name: 'get_complaint_by_id',
    blurb: 'Fetch a complete public CFPB complaint record by numeric complaint ID including full consumer narrative when available.',
  },
  {
    name: 'search_by_product_state',
    blurb: 'Filter CFPB consumer complaints by financial product category and 2-letter U.S. state code with top company and issue counts.',
  },
];

const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

function ok(data: Record<string, unknown> & { summary: string }) {
  return {
    content: [{ type: 'text' as const, text: `${data.summary}\n\n${JSON.stringify(data, null, 2)}` }],
    structuredContent: data,
  };
}

function fail(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: `${e instanceof InputError ? 'Error' : 'Upstream CFPB API error'}: ${msg}` }],
  };
}

const wrap = <A>(fn: (a: A) => Promise<Record<string, unknown> & { summary: string }>) => async (a: A) => {
  try {
    return ok(await fn(a));
  } catch (e) {
    return fail(e);
  }
};

export function createServer(fetchText: FetchText): McpServer {
  const server = new McpServer({ name: REPO, version: VERSION });

  server.registerTool(
    'search_complaints',
    {
      title: 'Search CFPB consumer complaints',
      description:
        'Full-text search over the official CFPB Consumer Complaint Database. Filter by search term, company, product, state, date range, or whether a consumer narrative is present.',
      inputSchema: {
        query: z.string().optional().describe('Free-text search query (e.g. "wire fraud", "overdraft fee", "credit report error").'),
        company: z.string().optional().describe('Optional CFPB company name filter (e.g. "EQUIFAX, INC.").'),
        product: z.string().optional().describe('Optional CFPB product category (e.g. "Mortgage", "Credit card", "Debt collection").'),
        state: z.string().optional().describe('Optional 2-letter U.S. state code (e.g. "CA", "NY", "TX").'),
        date_received_min: z.string().optional().describe('Optional earliest received date in YYYY-MM-DD format.'),
        date_received_max: z.string().optional().describe('Optional latest received date in YYYY-MM-DD format.'),
        has_narrative: z.boolean().optional().describe('If true, return only complaints with a published consumer narrative.'),
        sort: z.enum(['created_date_desc', 'created_date_asc', 'relevance_desc']).optional().describe('Sort order. Default "created_date_desc".'),
        limit: z.number().int().min(1).max(50).optional().describe('Maximum complaints to return (1 to 50). Default 10.'),
      },
      annotations: { title: 'Search CFPB consumer complaints', ...RO },
    },
    wrap((a: any) => searchComplaints(fetchText, a))
  );

  server.registerTool(
    'get_company_complaints',
    {
      title: 'Get CFPB complaints for a company',
      description:
        'Retrieve recent CFPB complaints and top product, issue, and timely-response aggregations for a specific financial institution or lender.',
      inputSchema: {
        company: z.string().describe('CFPB company name (e.g. "EQUIFAX, INC.", "WELLS FARGO & COMPANY", "JPMORGAN CHASE & CO.").'),
        product: z.string().optional().describe('Optional product category filter.'),
        state: z.string().optional().describe('Optional 2-letter U.S. state code.'),
        date_received_min: z.string().optional().describe('Optional earliest received date in YYYY-MM-DD format.'),
        limit: z.number().int().min(1).max(50).optional().describe('Maximum complaints to return (1 to 50). Default 10.'),
      },
      annotations: { title: 'Get CFPB complaints for a company', ...RO },
    },
    wrap((a: any) => getCompanyComplaints(fetchText, a))
  );

  server.registerTool(
    'get_complaint_trends',
    {
      title: 'Get CFPB complaint trend aggregations',
      description:
        'Compute aggregate CFPB complaint counts grouped by product, issue, company, company response, timely response, and submission channel for any filter combination.',
      inputSchema: {
        query: z.string().optional().describe('Optional free-text search term to scope aggregations.'),
        company: z.string().optional().describe('Optional company name filter.'),
        product: z.string().optional().describe('Optional product category filter.'),
        state: z.string().optional().describe('Optional 2-letter U.S. state code.'),
        date_received_min: z.string().optional().describe('Optional earliest received date in YYYY-MM-DD format.'),
        date_received_max: z.string().optional().describe('Optional latest received date in YYYY-MM-DD format.'),
      },
      annotations: { title: 'Get CFPB complaint trend aggregations', ...RO },
    },
    wrap((a: any) => getComplaintTrends(fetchText, a))
  );

  server.registerTool(
    'get_complaint_by_id',
    {
      title: 'Get CFPB complaint record by ID',
      description:
        'Look up a single public CFPB consumer complaint by its numeric complaint ID, returning full metadata and untruncated consumer narrative if published.',
      inputSchema: {
        complaint_id: z.union([z.number().int(), z.string()]).describe('Numeric CFPB complaint ID (e.g. 9985355).'),
      },
      annotations: { title: 'Get CFPB complaint record by ID', ...RO },
    },
    wrap((a: any) => getComplaintById(fetchText, a))
  );

  server.registerTool(
    'search_by_product_state',
    {
      title: 'Search CFPB complaints by product and state',
      description:
        'Filter CFPB consumer complaints by financial product category and 2-letter U.S. state code, returning matching complaints plus top companies and issues.',
      inputSchema: {
        product: z.string().describe('Financial product category (e.g. "Mortgage", "Credit card", "Debt collection", "Checking or savings account").'),
        state: z.string().describe('2-letter U.S. state code (e.g. "CA", "NY", "FL").'),
        issue: z.string().optional().describe('Optional specific issue filter.'),
        date_received_min: z.string().optional().describe('Optional earliest received date in YYYY-MM-DD format.'),
        limit: z.number().int().min(1).max(50).optional().describe('Maximum complaints to return (1 to 50). Default 10.'),
      },
      annotations: { title: 'Search CFPB complaints by product and state', ...RO },
    },
    wrap((a: any) => searchByProductState(fetchText, a))
  );

  return server;
}
