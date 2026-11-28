import {
  CATALOG_METADATA,
  RATE_CARDS,
  getVerifiedCard,
  getVerifiedCatalog,
  sha256Hex,
} from "./rate-cards.js";
import { estimateWorkloadCost } from "./estimator.js";
import { loadLiveLlmCatalog, resolveLlmModel, searchLiveModels } from "./live-models.js";

const SERVER_INFO = {
  name: "pricing-beacon-mcp",
  title: "Pricing Beacon Verified Cloud & Live 470+ AI Model Rate-Card MCP",
  version: "2.0.0",
};

const SUPPORTED_PROTOCOL_VERSION = "2025-06-18";

export const MCP_TOOLS = [
  {
    name: "list_verified_providers",
    description:
      "List all verified Cloud compute and baseline LLM providers in Pricing Beacon with effective dates, official pricing URLs, SHA-256 digests, and live model catalog count.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        category: {
          type: "string",
          enum: ["all", "compute", "llm"],
          description: "Filter providers by category: all, compute, or llm.",
        },
      },
    },
  },
  {
    name: "search_live_models",
    description:
      "Search 470+ live real-time LLM models from OpenRouter's public catalog by keyword, tool-calling support, and max input/output USD per 1M tokens. Ranked cheapest first with SHA-256 hashes.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        query: { type: "string", maxLength: 80, description: "Filter by vendor or model name (e.g. gemini, claude, deepseek, qwen, openai)." },
        toolsOnly: { type: "boolean", description: "Only return models supporting function/tool calling (default true)." },
        excludeFree: { type: "boolean", description: "Exclude $0 free-tier models (default false)." },
        maxInputPerMillionUsd: { type: "number", minimum: 0 },
        maxOutputPerMillionUsd: { type: "number", minimum: 0 },
        limit: { type: "integer", minimum: 1, maximum: 20 },
      },
    },
  },
  {
    name: "get_provider_pricing",
    description:
      "Get the full verified rate card, unit prices, free tier allowances, official source URL, and SHA-256 digest for any Cloud compute provider or live LLM model ID.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["providerId"],
      properties: {
        providerId: {
          type: "string",
          minLength: 1,
          maxLength: 120,
          description: "Verified provider ID (e.g. cloudflare_workers) or live OpenRouter model ID (e.g. anthropic/claude-haiku-5.5).",
        },
      },
    },
  },
  {
    name: "estimate_workload_cost",
    description:
      "Deterministically calculate and compare monthly USD costs across selected compute providers and verified or live OpenRouter LLM models for a given workload profile.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        computeProviders: {
          type: "array",
          items: {
            type: "string",
            enum: RATE_CARDS.filter((c) => c.category === "compute").map((c) => c.id),
          },
        },
        llmProviders: {
          type: "array",
          items: { type: "string", minLength: 1, maxLength: 120 },
          description: "Baseline LLM IDs or live OpenRouter model IDs (e.g. deepseek/deepseek-v4.1-flash-1017).",
        },
        monthlyRequests: { type: "number", minimum: 0, maximum: 5_000_000_000 },
        avgCpuMs: { type: "number", minimum: 0.1, maximum: 300_000 },
        avgWallMs: { type: "number", minimum: 0.1, maximum: 900_000 },
        memoryMb: { type: "number", minimum: 128, maximum: 10_240 },
        monthlyEgressGb: { type: "number", minimum: 0, maximum: 1_000_000 },
        monthlyInputTokensM: { type: "number", minimum: 0, maximum: 1_000_000 },
        monthlyOutputTokensM: { type: "number", minimum: 0, maximum: 1_000_000 },
        cacheHitRatio: { type: "number", minimum: 0, maximum: 1 },
        seats: { type: "integer", minimum: 1, maximum: 500 },
      },
    },
  },
];

function corsHeaders(extra = {}) {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers":
      "Content-Type, Accept, Authorization, MCP-Protocol-Version, Mcp-Session-Id",
    "Access-Control-Expose-Headers": "Mcp-Session-Id, MCP-Protocol-Version",
    "Access-Control-Max-Age": "86400",
    ...extra,
  };
}

function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: corsHeaders({
      "Content-Type": "application/json; charset=utf-8",
      ...extraHeaders,
    }),
  });
}

async function handleToolCall(name, args = {}, options = {}) {
  try {
    if (name === "list_verified_providers") {
      const category = args?.category || "all";
      if (!["all", "compute", "llm"].includes(category)) {
        return {
          isError: true,
          content: [{ type: "text", text: `Invalid category '${category}'. Use all, compute, or llm.` }],
        };
      }
      const catalog = await getVerifiedCatalog(category);
      const liveFeed = await loadLiveLlmCatalog(options);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                ...catalog,
                liveLlmFeed: {
                  source: liveFeed.source,
                  totalModels: liveFeed.totalModels,
                  toolCapableCount: liveFeed.toolCapableCount,
                  catalogSha256: liveFeed.catalogSha256,
                },
              },
              null,
              2
            ),
          },
        ],
      };
    }

    if (name === "search_live_models") {
      const result = await searchLiveModels(args || {}, options);
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }

    if (name === "get_provider_pricing") {
      if (!args?.providerId || typeof args.providerId !== "string") {
        return {
          isError: true,
          content: [{ type: "text", text: "Missing required argument: providerId." }],
        };
      }
      const card = (await getVerifiedCard(args.providerId)) || (await resolveLlmModel(args.providerId, options));
      if (!card) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `Unknown providerId '${args.providerId}'. Use list_verified_providers or search_live_models.`,
            },
          ],
        };
      }
      return { content: [{ type: "text", text: JSON.stringify(card, null, 2) }] };
    }

    if (name === "estimate_workload_cost") {
      const extraCards = {};
      if (Array.isArray(args?.llmProviders)) {
        const liveFeed = await loadLiveLlmCatalog(options);
        for (const m of liveFeed.models) {
          extraCards[m.id] = m;
        }
      }
      const quote = await estimateWorkloadCost(args || {}, extraCards);
      if (!quote.ok) {
        return { isError: true, content: [{ type: "text", text: quote.reason }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(quote, null, 2) }] };
    }

    return {
      isError: true,
      content: [{ type: "text", text: `Unknown tool '${name}'.` }],
    };
  } catch (err) {
    return {
      isError: true,
      content: [{ type: "text", text: `Tool execution failed: ${err?.message || String(err)}` }],
    };
  }
}

async function handleMcpPost(request, options = {}) {
  let payload;
  try {
    payload = await request.json();
  } catch {
    return jsonResponse(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error: invalid JSON" } },
      400
    );
  }

  if (!payload || payload.jsonrpc !== "2.0" || typeof payload.method !== "string") {
    return jsonResponse(
      { jsonrpc: "2.0", id: payload?.id ?? null, error: { code: -32600, message: "Invalid JSON-RPC 2.0 request" } },
      400
    );
  }

  const { id, method, params } = payload;

  if (method === "notifications/initialized" || id === undefined) {
    return new Response(null, { status: 202, headers: corsHeaders() });
  }

  if (method === "initialize") {
    const sessionId = request.headers.get("Mcp-Session-Id") || crypto.randomUUID();
    return jsonResponse(
      {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: SUPPORTED_PROTOCOL_VERSION,
          capabilities: { tools: { listChanged: false } },
          serverInfo: SERVER_INFO,
        },
      },
      200,
      {
        "Mcp-Session-Id": sessionId,
        "MCP-Protocol-Version": SUPPORTED_PROTOCOL_VERSION,
      }
    );
  }

  if (method === "ping") {
    return jsonResponse({ jsonrpc: "2.0", id, result: {} });
  }

  if (method === "tools/list") {
    return jsonResponse({
      jsonrpc: "2.0",
      id,
      result: { tools: MCP_TOOLS },
    });
  }

  if (method === "tools/call") {
    const result = await handleToolCall(params?.name, params?.arguments || {}, options);
    return jsonResponse({ jsonrpc: "2.0", id, result });
  }

  return jsonResponse(
    {
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    },
    200
  );
}

export function createHandler(options = {}) {
  async function handleRequest(request, pathnameOverride = null) {
    const url = new URL(request.url);
    const pathname = pathnameOverride || url.pathname;

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    if (pathname === "/mcp") {
      if (request.method === "POST") {
        return handleMcpPost(request, options);
      }
      if (request.method === "GET") {
        return jsonResponse({
          protocol: "MCP Streamable HTTP",
          protocolVersion: SUPPORTED_PROTOCOL_VERSION,
          serverInfo: SERVER_INFO,
          endpoint: "/mcp",
          usage: "Send JSON-RPC 2.0 POST requests (initialize, tools/list, tools/call).",
          tools: MCP_TOOLS.map((t) => t.name),
        });
      }
      return jsonResponse({ error: "Method not allowed" }, 405);
    }

    if (pathname === "/api/rate-cards" && request.method === "GET") {
      const category = url.searchParams.get("category") || "all";
      const catalog = await getVerifiedCatalog(category);
      return jsonResponse(catalog);
    }

    if (pathname === "/api/live-models" && request.method === "GET") {
      const result = await searchLiveModels(
        {
          query: url.searchParams.get("q") || "",
          toolsOnly: url.searchParams.get("toolsOnly") !== "false",
          limit: Number(url.searchParams.get("limit")) || 12,
        },
        options
      );
      return jsonResponse(result);
    }

    if (pathname === "/mcp.json" && request.method === "GET") {
      return jsonResponse({
        protocol: "MCP Streamable HTTP",
        protocolVersion: SUPPORTED_PROTOCOL_VERSION,
        transport: "streamable-http",
        endpoint: "/mcp",
        serverInfo: SERVER_INFO,
        tools: MCP_TOOLS,
      });
    }

    if (pathname === "/health" || pathname === "/") {
      const catalogSha256 = await sha256Hex(RATE_CARDS);
      return jsonResponse({
        status: "ok",
        service: SERVER_INFO.name,
        version: SERVER_INFO.version,
        catalogVersion: CATALOG_METADATA.catalogVersion,
        catalogSha256,
        providerCount: RATE_CARDS.length,
        endpoints: {
          mcp: "/mcp",
          mcpSchema: "/mcp.json",
          rateCards: "/api/rate-cards",
          liveModels: "/api/live-models",
          health: "/health",
        },
      });
    }

    return jsonResponse({ error: "Not found" }, 404);
  }

  return {
    fetch: (request) => handleRequest(request, null),
    handleRequest,
  };
}

const defaultHandler = createHandler();
export const handleRequest = defaultHandler.handleRequest;
export default defaultHandler;
