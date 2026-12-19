import { deductExternalUserCredits } from '../external/User.js';

const AUXILIARY_OPERATION_MULTIPLIER = 2;
const SAMSAR_CREDITS_PER_USD = 100;
const SAMSAR_USD_PER_CREDIT = 1 / SAMSAR_CREDITS_PER_USD;
const UTILITY_USD_RATES = Object.freeze({
  elevenlabsTts: Object.freeze({
    usdPer1kCharacters: 0.12,
  }),
  samsar: Object.freeze({
    creditsPerUsd: SAMSAR_CREDITS_PER_USD,
    usdPerCredit: SAMSAR_USD_PER_CREDIT,
  }),
});

function buildError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function normalizeOptionalString(value) {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();
  return trimmed || null;
}

function normalizeMetadata(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }

  return value;
}

function normalizeUtilityType(payload = {}) {
  const rawValue =
    normalizeOptionalString(payload.utility_type) ||
    normalizeOptionalString(payload.utilityType) ||
    normalizeOptionalString(payload.type) ||
    normalizeOptionalString(payload.usage_type) ||
    normalizeOptionalString(payload.usageType);

  if (!rawValue) {
    throw buildError('utility_type is required.');
  }

  const normalizedValue = rawValue.toLowerCase();
  if (
    normalizedValue === 'elevenlabs_tts'
    || normalizedValue === 'tts'
    || normalizedValue === 'elevenlabs:text_to_speech'
  ) {
    return 'elevenlabs_tts';
  }

  if (
    normalizedValue === 'elevenlabs_stt'
    || normalizedValue === 'stt'
    || normalizedValue === 'transcription'
    || normalizedValue === 'elevenlabs:transcription'
  ) {
    return 'elevenlabs_stt';
  }

  if (
    normalizedValue === 'firecrawl'
    || normalizedValue === 'firecrawl_crawl'
    || normalizedValue === 'crawl'
  ) {
    return 'firecrawl';
  }

  throw buildError(`Unsupported utility_type "${rawValue}".`);
}

function resolveElevenLabsCharacterCount(payload = {}) {
  const text =
    typeof payload.text === 'string'
      ? payload.text
      : typeof payload.content === 'string'
        ? payload.content
        : '';

  return text.length > 0 ? text.length : 0;
}

function calculateCreditsFromUsd(costUsd) {
  const normalizedCostUsd = Number.isFinite(costUsd) ? Math.max(0, costUsd) : 0;
  return normalizedCostUsd * SAMSAR_CREDITS_PER_USD * AUXILIARY_OPERATION_MULTIPLIER;
}

export function calculateExternalUserUtilityCharge(payload = {}) {
  const utilityType = normalizeUtilityType(payload);
  const pricingMultiplier = AUXILIARY_OPERATION_MULTIPLIER;
  const model =
    normalizeOptionalString(payload.model) ||
    normalizeOptionalString(payload.model_id) ||
    normalizeOptionalString(payload.modelId);
  let provider = null;
  let costUsd = 0;
  let units = {};

  if (utilityType === 'elevenlabs_tts') {
    provider = 'elevenlabs';
    const characters = resolveElevenLabsCharacterCount(payload);
    if (characters <= 0) {
      throw buildError('Source text is required for elevenlabs_tts charges.');
    }

    costUsd = (characters / 1000) * UTILITY_USD_RATES.elevenlabsTts.usdPer1kCharacters;
    units = {
      characters,
      usdPer1kCharacters: UTILITY_USD_RATES.elevenlabsTts.usdPer1kCharacters,
    };
  } else {
    // This standalone endpoint has no provider receipt or measured media.
    // Do not settle caller-reported transcription time or crawl usage.
    throw buildError('This utility requires server-verified usage.', 422);
  }

  return {
    utilityType,
    provider,
    model,
    costUsd,
    pricingMultiplier,
    credits: calculateCreditsFromUsd(costUsd),
    creditsPerDollar: UTILITY_USD_RATES.samsar.creditsPerUsd,
    samsarUsdPerCredit: UTILITY_USD_RATES.samsar.usdPerCredit,
    units,
  };
}

export async function chargeExternalUserUtilityUsage({
  externalUser,
  payload = {},
} = {}) {
  if (!externalUser?._id) {
    throw buildError('External user is required for utility charges.');
  }

  const quote = calculateExternalUserUtilityCharge(payload);
  const normalizedMetadata = normalizeMetadata(payload.metadata);
  const source = `external_utility_${quote.utilityType}`;

  const deduction = await deductExternalUserCredits({
    externalUser,
    credits: quote.credits,
    countAsRequest: false,
    source,
    metadata: {
      requestType: 'API',
      category: 'external_utility',
      utilityType: quote.utilityType,
      provider: quote.provider,
      model: quote.model,
      costUsd: quote.costUsd,
      samsarCreditsPerUsd: quote.creditsPerDollar,
      samsarUsdPerCredit: quote.samsarUsdPerCredit,
      pricingMultiplier: quote.pricingMultiplier,
      creditsCalculated: quote.credits,
      units: quote.units,
      clientMetadata: normalizedMetadata,
    },
  });

  return {
    utilityType: quote.utilityType,
    provider: quote.provider,
    model: quote.model,
    creditsCharged: deduction.creditsCharged,
    remainingCredits: deduction.remainingCredits ?? null,
    pricing: {
      costUsd: quote.costUsd,
      pricingMultiplier: quote.pricingMultiplier,
      creditsPerDollar: quote.creditsPerDollar,
      samsarUsdPerCredit: quote.samsarUsdPerCredit,
      units: quote.units,
    },
    external_user: deduction.externalUser ?? null,
    externalUser: deduction.externalUser ?? null,
  };
}
