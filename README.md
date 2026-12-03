# cfpb-consumer-complaints-mcp

Live U.S. consumer financial complaints, company compliance breakdowns, aggregate complaint trends, full complaint records by ID, and product/state analytics over Model Context Protocol (MCP). Compliance teams, FinTech risk analysts, and researchers can query the Consumer Financial Protection Bureau API directly with zero API keys and zero sign-up. It works right out of the box.

## Hosted endpoint

Point any Streamable HTTP MCP client at the free hosted Cloudflare Worker endpoint.

```text
https://cfpb-consumer-complaints-mcp.lipmichal.workers.dev/mcp
```

## Available tools

| Tool | Purpose |
| --- | --- |
| `search_complaints` | Full-text search across CFPB consumer financial complaints by query, company, product, state, narrative, or date range |
| `get_company_complaints` | Pull recent complaints plus top product, issue, and timely-response breakdowns for a specific financial institution |
| `get_complaint_trends` | Retrieve aggregate complaint counts grouped by product, issue, company, response outcome, and submission channel |
| `get_complaint_by_id` | Look up a complete public CFPB complaint record by numeric ID including untruncated consumer narrative |
| `search_by_product_state` | Filter consumer complaints by financial product category and 2-letter U.S. state code with top companies and issues |

## Client configuration

Add the remote URL to Claude Desktop, Cursor, or VS Code MCP settings.

```json
{
  "mcpServers": {
    "cfpb-consumer-complaints": {
      "url": "https://cfpb-consumer-complaints-mcp.lipmichal.workers.dev/mcp"
    }
  }
}
```

## Run locally over stdio

You can also run the server locally on Node 20 or newer over stdio.

```bash
npm install
npm run build
npm start
```

## Compliance and reliability

Every upstream request to `www.consumerfinance.gov` sends a clear `User-Agent` header (`McpStamp-CFPB/1.0 (hello@mcpstamp.com)`). Cloudflare edge caching applies only to HTTP 2xx responses, so upstream errors don't stick in cache. All five tools declare read-only, non-destructive, idempotent, open-world annotations, and the Worker negotiates protocol version `2026-07-28` cleanly to `2025-11-25`.

## More MCP Servers and Readiness Check

This server belongs to the public MCP directory maintained by MCPStamp and Zovo.

- [Free live-data MCP directory](https://www.mcpstamp.com/free-servers/) with hosted keyless endpoints and client setup guides.
- [Free MCP readiness checker](https://www.mcpstamp.com/check/) to score any MCP server for Claude, ChatGPT, and registry submission.
- [MCP Readiness Audit ($490)](https://www.mcpstamp.com/services/#audit) for teams shipping a production server who want a hands-on security, schema, and store review.
- [Zovo Pro MCP Bundle ($39 one-time)](https://mcp.zovo.one/buy/bundle?src=gh.cfpb-consumer-complaints-mcp) with hosted commercial servers and priority endpoints.
