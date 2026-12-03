import { describe, expect, it } from 'vitest';
import {
  getCompanyComplaints,
  getComplaintById,
  getComplaintTrends,
  InputError,
  searchByProductState,
  searchComplaints,
} from '../src/core.js';
import worker, { normalizeProtocolVersion } from '../src/worker.js';
import type { FetchText } from '../src/types.js';

const mockFetch = (payload: unknown): FetchText => async () => JSON.stringify(payload);

describe('CFPB core tools', () => {
  it('searches CFPB complaints with query, state, and date filters', async () => {
    let seenUrl = '';
    const fetchText: FetchText = async (url) => {
      seenUrl = url;
      return JSON.stringify({
        hits: {
          total: { value: 420 },
          hits: [
            {
              _id: '9985355',
              _source: {
                complaint_id: '9985355',
                date_received: '2026-08-29',
                company: 'WELLS FARGO & COMPANY',
                product: 'Mortgage',
                issue: 'Trouble during payment process',
                state: 'CA',
                timely: 'Yes',
                has_narrative: true,
                complaint_what_happened: 'Billing statement showed wrong escrow amount.',
              },
            },
          ],
        },
      });
    };

    const res = await searchComplaints(fetchText, {
      query: 'escrow',
      state: 'ca',
      date_received_min: '2026-01-01',
      limit: 5,
    });
    expect(seenUrl).toContain('search_term=escrow');
    expect(seenUrl).toContain('state=CA');
    expect(seenUrl).toContain('date_received_min=2026-01-01');
    expect(res.total_matches).toBe(420);
    expect(res.complaints[0].company).toBe('WELLS FARGO & COMPANY');
  });

  it('rejects malformed dates and state codes', async () => {
    await expect(searchComplaints(mockFetch({}), { date_received_min: '2026/01/01' })).rejects.toThrow(InputError);
    await expect(searchComplaints(mockFetch({}), { state: 'California' })).rejects.toThrow(InputError);
  });

  it('retrieves company complaints with top product and issue breakdowns', async () => {
    await expect(getCompanyComplaints(mockFetch({}), { company: '  ' })).rejects.toThrow(InputError);

    const res = await getCompanyComplaints(
      mockFetch({
        hits: {
          total: { value: 1500 },
          hits: [{ _id: '101', _source: { complaint_id: '101', company: 'EQUIFAX, INC.', product: 'Credit reporting' } }],
        },
        aggregations: {
          product: { product: { buckets: [{ key: 'Credit reporting', doc_count: 1400 }] } },
          issue: { issue: { buckets: [{ key: 'Incorrect information on your report', doc_count: 900 }] } },
          timely: { timely: { buckets: [{ key: 'Yes', doc_count: 1490 }] } },
        },
      }),
      { company: 'EQUIFAX, INC.' }
    );
    expect(res.total_matches).toBe(1500);
    expect(res.top_products[0].key).toBe('Credit reporting');
    expect(res.top_issues[0].count).toBe(900);
  });

  it('aggregates complaint trends with size=0', async () => {
    let seenUrl = '';
    const fetchText: FetchText = async (url) => {
      seenUrl = url;
      return JSON.stringify({
        hits: { total: { value: 9800 }, hits: [] },
        aggregations: {
          product: { product: { buckets: [{ key: 'Credit card', doc_count: 5000 }] } },
          company: { company: { buckets: [{ key: 'JPMORGAN CHASE & CO.', doc_count: 1200 }] } },
          company_response: { company_response: { buckets: [{ key: 'Closed with explanation', doc_count: 8000 }] } },
        },
      });
    };

    const res = await getComplaintTrends(fetchText, { query: 'chargeback' });
    expect(seenUrl).toContain('size=0');
    expect(res.total_complaints).toBe(9800);
    expect(res.by_company[0].key).toBe('JPMORGAN CHASE & CO.');
  });

  it('fetches full complaint by numeric ID and rejects invalid IDs', async () => {
    await expect(getComplaintById(mockFetch({}), { complaint_id: 'abc' })).rejects.toThrow(InputError);
    await expect(getComplaintById(mockFetch({ hits: { hits: [] } }), { complaint_id: 999 })).rejects.toThrow(InputError);

    const longText = 'A'.repeat(700);
    const res = await getComplaintById(
      mockFetch({
        hits: {
          hits: [
            {
              _id: '9985355',
              _source: {
                complaint_id: '9985355',
                company: 'BANK OF AMERICA, NATIONAL ASSOCIATION',
                product: 'Checking or savings account',
                issue: 'Managing an account',
                complaint_what_happened: longText,
              },
            },
          ],
        },
      }),
      { complaint_id: 9985355 }
    );
    expect(res.complaint.narrative?.length).toBe(700);
  });

  it('filters by product and state and validates required inputs', async () => {
    await expect(searchByProductState(mockFetch({}), { product: '', state: 'NY' })).rejects.toThrow(InputError);
    await expect(searchByProductState(mockFetch({}), { product: 'Mortgage', state: 'NEWYORK' })).rejects.toThrow(InputError);

    const res = await searchByProductState(
      mockFetch({
        hits: {
          total: { value: 320 },
          hits: [{ _id: '555', _source: { complaint_id: '555', company: 'CITIBANK, N.A.', product: 'Mortgage', state: 'NY' } }],
        },
        aggregations: {
          company: { company: { buckets: [{ key: 'CITIBANK, N.A.', doc_count: 80 }] } },
        },
      }),
      { product: 'Mortgage', state: 'ny' }
    );
    expect(res.state).toBe('NY');
    expect(res.top_companies[0].key).toBe('CITIBANK, N.A.');
  });

  it('throws on invalid JSON from upstream', async () => {
    await expect(searchComplaints(async () => '{bad', {})).rejects.toThrow(/invalid JSON/i);
  });
});

describe('Worker HTTP and MCP protocol', () => {
  it('normalizes protocol version 2026-07-28 to 2025-11-25', () => {
    const req = new Request('https://example.com/mcp', {
      method: 'POST',
      headers: { 'mcp-protocol-version': '2026-07-28' },
    });
    expect(normalizeProtocolVersion(req).headers.get('mcp-protocol-version')).toBe('2025-11-25');
  });

  it('serves /health, /, OPTIONS, and 405 on GET /mcp', async () => {
    const health = await worker.fetch(new Request('https://example.com/health'));
    expect(health.status).toBe(200);
    expect(((await health.json()) as { name: string }).name).toBe('cfpb-consumer-complaints-mcp');

    const home = await worker.fetch(new Request('https://example.com/'));
    expect(home.status).toBe(200);

    const opt = await worker.fetch(new Request('https://example.com/mcp', { method: 'OPTIONS' }));
    expect(opt.status).toBe(204);

    const getMcp = await worker.fetch(new Request('https://example.com/mcp', { method: 'GET' }));
    expect(getMcp.status).toBe(405);
  });

  it('handles initialize and tools/list over Streamable HTTP with Grade A annotations', async () => {
    const initRes = await worker.fetch(
      new Request('https://example.com/mcp', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'mcp-protocol-version': '2026-07-28',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: { protocolVersion: '2026-07-28', capabilities: {}, clientInfo: { name: 'vitest', version: '1.0' } },
        }),
      })
    );
    expect(initRes.status).toBe(200);

    const listRes = await worker.fetch(
      new Request('https://example.com/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
      })
    );
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as { result: { tools: Array<{ annotations?: { readOnlyHint?: boolean } }> } };
    expect(listJson.result.tools).toHaveLength(5);
    expect(listJson.result.tools.every((t) => t.annotations?.readOnlyHint === true)).toBe(true);
  });
});
