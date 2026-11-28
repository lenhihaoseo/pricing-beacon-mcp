import { RATE_CARD_BY_ID, CATALOG_METADATA, sha256Hex } from "./rate-cards.js";

function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function num(val, fallback, min = 0, max = 1e12) {
  if (val === undefined || val === null || val === "") return fallback;
  const parsed = Number(val);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    throw new Error(`Invalid numeric value: ${val} (expected ${min}..${max})`);
  }
  return parsed;
}

export function estimateComputeCost(providerId, input = {}) {
  const card = RATE_CARD_BY_ID[providerId];
  if (!card || card.category !== "compute") {
    return { ok: false, reason: `Unknown compute provider '${providerId}'.` };
  }

  const monthlyRequests = num(input.monthlyRequests, 5_000_000, 0, 5_000_000_000);
  const avgCpuMs = num(input.avgCpuMs, 8, 0.1, 300_000);
  const avgWallMs = num(input.avgWallMs, Math.max(avgCpuMs, 120), avgCpuMs, 900_000);
  const memoryMb = num(input.memoryMb, 256, 128, 10_240);
  const monthlyEgressGb = num(input.monthlyEgressGb, 150, 0, 1_000_000);
  const seats = num(input.seats, 1, 1, 500);

  if (providerId === "cloudflare_workers") {
    const fitsFree =
      monthlyRequests <= card.freeTier.monthlyRequestsApprox &&
      avgCpuMs <= card.freeTier.maxCpuMsPerRequest;

    if (fitsFree && input.forcePaid !== true) {
      return {
        ok: true,
        providerId,
        providerName: card.name,
        planApplied: "Workers Free ($0/mo)",
        monthlyTotalUsd: 0,
        lineItems: [
          { label: "Base subscription (Free tier)", amountUsd: 0 },
          { label: `Requests (${(monthlyRequests / 1e6).toFixed(2)}M <= ~3M/mo)`, amountUsd: 0 },
          { label: `Active CPU (${avgCpuMs}ms/req <= 10ms cap)`, amountUsd: 0 },
          { label: `Bandwidth egress (${monthlyEgressGb} GB)`, amountUsd: 0 },
        ],
        assumptions: { monthlyRequests, avgCpuMs, avgWallMs, memoryMb, monthlyEgressGb },
        sourceUrl: card.sourceUrl,
        effectiveDate: card.effectiveDate,
      };
    }

    const p = card.paidPlan;
    const totalCpuMs = monthlyRequests * avgCpuMs;
    const extraReqs = Math.max(0, monthlyRequests - p.includedRequests);
    const extraCpuMs = Math.max(0, totalCpuMs - p.includedCpuMs);
    const reqCost = (extraReqs / 1_000_000) * p.overagePerMillionRequestsUsd;
    const cpuCost = (extraCpuMs / 1_000_000) * p.overagePerMillionCpuMsUsd;
    const total = round2(p.baseMonthlyUsd + reqCost + cpuCost);

    return {
      ok: true,
      providerId,
      providerName: card.name,
      planApplied: "Workers Paid ($5/mo base)",
      monthlyTotalUsd: total,
      lineItems: [
        { label: "Workers Paid base plan (incl. 10M req + 30M CPU-ms)", amountUsd: round2(p.baseMonthlyUsd) },
        { label: `Extra requests (${(extraReqs / 1e6).toFixed(2)}M @ $0.30/1M)`, amountUsd: round2(reqCost) },
        { label: `Extra active CPU (${(extraCpuMs / 1e6).toFixed(2)}M ms @ $0.02/1M ms)`, amountUsd: round2(cpuCost) },
        { label: `Bandwidth egress (${monthlyEgressGb} GB @ $0.00/GB)`, amountUsd: 0 },
      ],
      assumptions: { monthlyRequests, avgCpuMs, avgWallMs, memoryMb, monthlyEgressGb },
      sourceUrl: card.sourceUrl,
      effectiveDate: card.effectiveDate,
    };
  }

  if (providerId === "aws_lambda") {
    const f = card.freeTier;
    const p = card.paidPlan;
    const memoryGb = memoryMb / 1024;
    const totalGbSeconds = monthlyRequests * (avgWallMs / 1000) * memoryGb;
    const billableReqs = Math.max(0, monthlyRequests - f.monthlyRequests);
    const billableGbSec = Math.max(0, totalGbSeconds - f.monthlyGbSeconds);
    const billableEgressGb = Math.max(0, monthlyEgressGb - f.monthlyEgressGb);

    const reqCost = (billableReqs / 1_000_000) * p.perMillionRequestsUsd;
    const computeCost = billableGbSec * p.perGbSecondArm64Usd;
    const egressCost = billableEgressGb * p.egressPerGbUsd;
    const total = round2(reqCost + computeCost + egressCost);

    return {
      ok: true,
      providerId,
      providerName: card.name,
      planApplied: "AWS Lambda Arm64 (after monthly free tier)",
      monthlyTotalUsd: total,
      lineItems: [
        { label: `Billable requests (${(billableReqs / 1e6).toFixed(2)}M after 1M free)`, amountUsd: round2(reqCost) },
        { label: `Wall-clock duration (${Math.round(billableGbSec).toLocaleString("en-US")} GB-s after 400k free)`, amountUsd: round2(computeCost) },
        { label: `Internet egress (${billableEgressGb.toFixed(1)} GB after 100 GB free @ $0.09/GB)`, amountUsd: round2(egressCost) },
      ],
      assumptions: { monthlyRequests, avgCpuMs, avgWallMs, memoryMb, monthlyEgressGb },
      sourceUrl: card.sourceUrl,
      effectiveDate: card.effectiveDate,
    };
  }

  if (providerId === "vercel_pro") {
    const p = card.paidPlan;
    const memoryGb = memoryMb / 1024;
    const activeCpuHours = (monthlyRequests * avgCpuMs) / 3_600_000;
    const provisionedGbHours = ((monthlyRequests * avgWallMs) / 3_600_000) * memoryGb;
    const invCost = (monthlyRequests / 1_000_000) * p.perMillionInvocationsUsd;
    const cpuCost = activeCpuHours * p.perActiveCpuHourUsd;
    const memCost = provisionedGbHours * p.perProvisionedGbHourUsd;
    const extraBwGb = Math.max(0, monthlyEgressGb - p.includedBandwidthGb);
    const bwCost = extraBwGb * p.overageBandwidthPerGbUsd;

    const rawUsage = invCost + cpuCost + memCost + bwCost;
    const creditPool = seats * p.includedUsageCreditUsd;
    const netUsageOverCredit = Math.max(0, rawUsage - creditPool);
    const seatCost = seats * p.baseMonthlyPerSeatUsd;
    const total = round2(seatCost + netUsageOverCredit);

    return {
      ok: true,
      providerId,
      providerName: card.name,
      planApplied: `Vercel Pro (${seats} seat, $${creditPool} usage credit included)`,
      monthlyTotalUsd: total,
      lineItems: [
        { label: `Pro seats (${seats} x $20/mo, includes $${creditPool} usage credit)`, amountUsd: round2(seatCost) },
        { label: `Fluid Compute raw usage (inv + CPU + mem + extra BW = $${round2(rawUsage)})`, amountUsd: round2(netUsageOverCredit) },
      ],
      usageBreakdownUsd: {
        invocations: round2(invCost),
        activeCpu: round2(cpuCost),
        provisionedMemory: round2(memCost),
        extraBandwidth: round2(bwCost),
        creditApplied: round2(Math.min(rawUsage, creditPool)),
      },
      assumptions: { monthlyRequests, avgCpuMs, avgWallMs, memoryMb, monthlyEgressGb, seats },
      sourceUrl: card.sourceUrl,
      effectiveDate: card.effectiveDate,
    };
  }

  return { ok: false, reason: `No compute estimator implemented for '${providerId}'.` };
}

export function estimateLlmCostFromCard(card, input = {}) {
  if (!card || !card.pricingPerMillionTokens) {
    return { ok: false, reason: "Invalid LLM rate card." };
  }
  const monthlyInputTokensM = num(input.monthlyInputTokensM, 25, 0, 1_000_000);
  const monthlyOutputTokensM = num(input.monthlyOutputTokensM, 8, 0, 1_000_000);
  const cacheHitRatio = num(input.cacheHitRatio, 0.2, 0, 1);

  const rates = card.pricingPerMillionTokens;
  const cachedInputM = monthlyInputTokensM * cacheHitRatio;
  const freshInputM = monthlyInputTokensM - cachedInputM;

  const freshInputCost = freshInputM * rates.inputUsd;
  const cachedInputCost = cachedInputM * rates.cachedInputUsd;
  const outputCost = monthlyOutputTokensM * rates.outputUsd;
  const total = round2(freshInputCost + cachedInputCost + outputCost);

  return {
    ok: true,
    providerId: card.id,
    providerName: card.name,
    planApplied: card.source === "openrouter-live" ? "Live OpenRouter API rate" : "Standard API pay-as-you-go",
    monthlyTotalUsd: total,
    lineItems: [
      { label: `Fresh input (${freshInputM.toFixed(2)}M tokens @ $${rates.inputUsd}/1M)`, amountUsd: round2(freshInputCost) },
      { label: `Cached input (${cachedInputM.toFixed(2)}M tokens @ $${rates.cachedInputUsd}/1M)`, amountUsd: round2(cachedInputCost) },
      { label: `Output (${monthlyOutputTokensM.toFixed(2)}M tokens @ $${rates.outputUsd}/1M)`, amountUsd: round2(outputCost) },
    ],
    assumptions: { monthlyInputTokensM, monthlyOutputTokensM, cacheHitRatio },
    sourceUrl: card.sourceUrl,
    effectiveDate: card.effectiveDate || CATALOG_METADATA.effectiveDate,
    source: card.source || "verified-baseline",
  };
}

export function estimateLlmCost(providerId, input = {}, extraCardsById = {}) {
  const card = extraCardsById[providerId] || RATE_CARD_BY_ID[providerId];
  if (!card || card.category !== "llm") {
    return { ok: false, reason: `Unknown LLM provider '${providerId}'.` };
  }
  return estimateLlmCostFromCard(card, input);
}

export async function estimateWorkloadCost(args = {}, extraCardsById = {}) {
  const computeIds = Array.isArray(args.computeProviders) && args.computeProviders.length > 0
    ? args.computeProviders
    : ["cloudflare_workers", "aws_lambda", "vercel_pro"];
  const llmIds = Array.isArray(args.llmProviders) && args.llmProviders.length > 0
    ? args.llmProviders
    : ["openai_gpt4o_mini", "anthropic_claude_haiku", "google_gemini_flash_lite"];

  const computeQuotes = [];
  for (const id of computeIds) {
    const q = estimateComputeCost(id, args);
    if (!q.ok) return q;
    computeQuotes.push(q);
  }

  const llmQuotes = [];
  for (const id of llmIds) {
    const q = estimateLlmCost(id, args, extraCardsById);
    if (!q.ok) return q;
    llmQuotes.push(q);
  }

  computeQuotes.sort((a, b) => a.monthlyTotalUsd - b.monthlyTotalUsd);
  llmQuotes.sort((a, b) => a.monthlyTotalUsd - b.monthlyTotalUsd);

  const lowestCompute = computeQuotes[0];
  const lowestLlm = llmQuotes[0];
  const combinedLowestMonthlyUsd = round2(
    (lowestCompute?.monthlyTotalUsd || 0) + (lowestLlm?.monthlyTotalUsd || 0)
  );

  const payload = {
    ok: true,
    catalogVersion: CATALOG_METADATA.catalogVersion,
    effectiveDate: CATALOG_METADATA.effectiveDate,
    currency: CATALOG_METADATA.currency,
    computeQuotes,
    llmQuotes,
    lowestCombination: {
      computeProvider: lowestCompute?.providerId || null,
      llmProvider: lowestLlm?.providerId || null,
      monthlyTotalUsd: combinedLowestMonthlyUsd,
    },
  };
  payload.quoteSha256 = await sha256Hex(payload);
  return payload;
}
