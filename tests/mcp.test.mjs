import assert from "node:assert/strict";
import test from "node:test";
import { createHandler } from "../src/index.js";
import { RATE_CARDS } from "../src/rate-cards.js";
import { clearLiveCatalogCache } from "../src/live-models.js";

const MOCK_OPENROUTER = {
  data: [
    {
      id: "deepseek/deepseek-v4.1-flash-1017",
      name: "DeepSeek V4.1 Flash",
      context_length: 1048576,
      supported_parameters: ["tools", "temperature"],
      pricing: { prompt: "0.00000015", completion: "0.0000006", input_cache_read: "0.000000003" },
    },
    {
      id: "anthropic/claude-haiku-5.5",
      name: "Anthropic: Claude Haiku 5.5",
      context_length: 1000000,
      supported_parameters: ["tools", "max_tokens"],
      pricing: { prompt: "0.0000001", completion: "0.0000005", input_cache_read: "0.00000001" },
    },
    {
      id: "google/gemini-4-hydrogen",
      name: "Google: Gemini 4 Hydrogen",
      context_length: 1048576,
      supported_parameters: ["tools"],
      pricing: { prompt: "0.0000015", completion: "0.0000075", input_cache_read: "0.000000075" },
    },
  ],
};

const mockFetch = async () =>
  new Response(JSON.stringify(MOCK_OPENROUTER), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });

const worker = createHandler({ fetchImpl: mockFetch, allowLive: true });

async function req(path, { method = "GET", body, headers = {} } = {}) {
  const init = { method, headers: { ...headers } };
  if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers["Content-Type"] = "application/json";
  }
  return worker.fetch(new Request(`https://pricing-beacon-mcp.example${path}`, init));
}

test("OPTIONS /mcp returns CORS headers including MCP-Protocol-Version", async () => {
  const res = await req("/mcp", { method: "OPTIONS" });
  assert.equal(res.status, 204);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), "*");
  assert.match(res.headers.get("Access-Control-Allow-Headers") || "", /MCP-Protocol-Version/i);
  assert.match(res.headers.get("Access-Control-Allow-Headers") || "", /Mcp-Session-Id/i);
});

test("GET /health reports verified catalog SHA-256 and v2 endpoints", async () => {
  const res = await req("/health");
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.status, "ok");
  assert.equal(data.version, "2.0.0");
  assert.equal(data.providerCount, RATE_CARDS.length);
  assert.match(data.catalogSha256, /^[0-9a-f]{64}$/);
});

test("MCP initialize -> notifications/initialized -> tools/list exposes all 4 v2 tools", async () => {
  clearLiveCatalogCache();
  const initRes = await req("/mcp", {
    method: "POST",
    body: {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test" } },
    },
  });
  const sid = initRes.headers.get("Mcp-Session-Id");
  assert.ok(sid && sid.length > 8);

  const notifRes = await req("/mcp", {
    method: "POST",
    headers: { "Mcp-Session-Id": sid },
    body: { jsonrpc: "2.0", method: "notifications/initialized", params: {} },
  });
  assert.equal(notifRes.status, 202);

  const listRes = await req("/mcp", {
    method: "POST",
    headers: { "Mcp-Session-Id": sid },
    body: { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
  });
  const names = (await listRes.json()).result.tools.map((t) => t.name);
  assert.deepEqual(names, [
    "list_verified_providers",
    "search_live_models",
    "get_provider_pricing",
    "estimate_workload_cost",
  ]);
});

test("tools/call search_live_models & get_provider_pricing resolve live OpenRouter models with SHA-256", async () => {
  clearLiveCatalogCache();
  const searchRes = await req("/mcp", {
    method: "POST",
    body: {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "search_live_models", arguments: { query: "deepseek", toolsOnly: true } },
    },
  });
  const searchData = JSON.parse((await searchRes.json()).result.content[0].text);
  assert.equal(searchData.ok, true);
  assert.equal(searchData.source, "openrouter-live");
  assert.equal(searchData.models[0].id, "deepseek/deepseek-v4.1-flash-1017");
  assert.equal(searchData.models[0].pricingPerMillionTokens.inputUsd, 0.15);
  assert.match(searchData.models[0].sha256, /^[0-9a-f]{64}$/);

  const cardRes = await req("/mcp", {
    method: "POST",
    body: {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "get_provider_pricing", arguments: { providerId: "anthropic/claude-haiku-5.5" } },
    },
  });
  const card = JSON.parse((await cardRes.json()).result.content[0].text);
  assert.equal(card.id, "anthropic/claude-haiku-5.5");
  assert.equal(card.pricingPerMillionTokens.outputUsd, 0.5);
});

test("tools/call estimate_workload_cost quotes live OpenRouter model IDs alongside Cloud compute", async () => {
  const res = await req("/mcp", {
    method: "POST",
    body: {
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: {
        name: "estimate_workload_cost",
        arguments: {
          computeProviders: ["cloudflare_workers", "aws_lambda"],
          llmProviders: ["deepseek/deepseek-v4.1-flash-1017", "anthropic/claude-haiku-5.5"],
          monthlyRequests: 15_000_000,
          avgCpuMs: 8,
          avgWallMs: 180,
          memoryMb: 256,
          monthlyEgressGb: 250,
          monthlyInputTokensM: 30,
          monthlyOutputTokensM: 10,
          cacheHitRatio: 0.25,
        },
      },
    },
  });
  const quote = JSON.parse((await res.json()).result.content[0].text);
  assert.equal(quote.ok, true);
  assert.equal(quote.lowestCombination.computeProvider, "cloudflare_workers");
  assert.equal(quote.lowestCombination.llmProvider, "anthropic/claude-haiku-5.5");
  assert.match(quote.quoteSha256, /^[0-9a-f]{64}$/);
});

test("tools/call rejects unknown provider cleanly with isError: true", async () => {
  const res = await req("/mcp", {
    method: "POST",
    body: {
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: { name: "get_provider_pricing", arguments: { providerId: "nonexistent_cloud" } },
    },
  });
  const body = await res.json();
  assert.equal(body.result.isError, true);
  assert.match(body.result.content[0].text, /Unknown providerId/);
});

test("Vercel Functions adapters (api/mcp.js & api/health.js) handle /api/* and rewritten /mcp cleanly", async () => {
  const mcpApi = await import("../api/mcp.js");
  const healthApi = await import("../api/health.js");

  const healthRes = await healthApi.GET(new Request("https://pricing-beacon-mcp.vercel.app/api/health"));
  assert.equal(healthRes.status, 200);
  const healthBody = await healthRes.json();
  assert.equal(healthBody.status, "ok");

  const optRes = await mcpApi.OPTIONS(
    new Request("https://pricing-beacon-mcp.vercel.app/api/mcp", { method: "OPTIONS" })
  );
  assert.equal(optRes.status, 204);
  assert.equal(optRes.headers.get("Access-Control-Allow-Origin"), "*");

  const listRes = await mcpApi.POST(
    new Request("https://pricing-beacon-mcp.vercel.app/api/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/list", params: {} }),
    })
  );
  assert.equal(listRes.status, 200);
  const listBody = await listRes.json();
  assert.equal(listBody.result.tools.length, 4);

  const schemaApi = await import("../api/mcp-json.js");
  const schemaRes = await schemaApi.GET(new Request("https://pricing-beacon-mcp.vercel.app/mcp.json"));
  assert.equal(schemaRes.status, 200);
  assert.equal(schemaRes.headers.get("Access-Control-Allow-Origin"), "*");
  const schemaBody = await schemaRes.json();
  assert.equal(schemaBody.protocolVersion, "2025-06-18");
  assert.equal(schemaBody.tools.length, 4);
  for (const t of schemaBody.tools) {
    assert.equal(t.inputSchema.additionalProperties, false, `Tool ${t.name} must lock additionalProperties: false`);
  }
});
