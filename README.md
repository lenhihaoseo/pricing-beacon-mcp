# Pricing Beacon MCP — Live Streamable HTTP Server (Origin 3)

Live MCP Endpoint: `https://pricing-beacon-mcp.vercel.app/mcp`
Health Check: https://pricing-beacon-mcp.vercel.app/health

Public read-only **MCP 2025-06-18 Streamable HTTP** server (Vercel Functions + Cloudflare Workers compatible) with full CORS support (`MCP-Protocol-Version`, `Mcp-Session-Id`), exposing 4 tools:
- `list_verified_providers`
- `search_live_models` (470+ live OpenRouter AI models)
- `get_provider_pricing`
- `estimate_workload_cost`

## Run Automated Tests
```bash
node --test "tests/*.test.mjs"
```
