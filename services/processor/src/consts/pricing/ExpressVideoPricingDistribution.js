export const EXPRESS_VIDEO_FIXED_PRICING_COMPONENTS_PER_SECOND = Object.freeze({
  pipeline: 4,
  inference: 4,
  image_gen_edit: 2,
  speech: 2,
  music: 2,
  effects_and_lipsync: 2,
});

export const EXPRESS_VIDEO_FIXED_COMPONENTS_TOTAL_PER_SECOND =
  Object.values(EXPRESS_VIDEO_FIXED_PRICING_COMPONENTS_PER_SECOND)
    .reduce((total, value) => total + value, 0);

export const EXPRESS_VIDEO_STAGE_CREDITS_PER_SECOND = Object.freeze({
  narrative_inference: EXPRESS_VIDEO_FIXED_PRICING_COMPONENTS_PER_SECOND.inference,
  image_generation: EXPRESS_VIDEO_FIXED_PRICING_COMPONENTS_PER_SECOND.image_gen_edit,
  speech_generation: EXPRESS_VIDEO_FIXED_PRICING_COMPONENTS_PER_SECOND.speech,
  music_generation: EXPRESS_VIDEO_FIXED_PRICING_COMPONENTS_PER_SECOND.music,
  sound_effect_generation: 1,
  lip_sync_generation: 1,
  narrator_avatar_generation: 4,
  pipeline: EXPRESS_VIDEO_FIXED_PRICING_COMPONENTS_PER_SECOND.pipeline,
});

export const EXPRESS_VIDEO_OPTIONAL_ADDON_CREDITS_PER_SECOND = Object.freeze({
  express_cta_generation: 1,
});

export const EXPRESS_VIDEO_NON_VIDEO_STAGE_CREDITS_PER_SECOND_TOTAL =
  Object.entries(EXPRESS_VIDEO_STAGE_CREDITS_PER_SECOND)
    .filter(([stageKey]) => stageKey !== 'narrator_avatar_generation')
    .reduce((total, [, value]) => total + value, 0);

export const EXPRESS_VIDEO_CREDITS_PER_SECOND_BY_MODEL = Object.freeze({
  RUNWAYML: 30,
  'VEO3.1I2V': 60,
  'VEO3.1I2VFAST': 36,
  COSMOS3SUPERI2V: 20,
  SEEDANCEI2V: 30,
  'SEEDANCE2.0I2V': 40,
  'SEEDANCE2.5I2V': 50,
  'SEEDANCE2.5FLASHI2V': 50,
  KLINGIMGTOVID4: 36,
  // Historical session aliases retain their fixed workflow rate.
  KLINGIMGTOVID3PRO: 36,
  KLINGIMGTOVIDTURBO: 36,
  HAPPYWANI2V: 36,
  HAPPYHORSEI2V: 36,
});

export const EXPRESS_VIDEO_PRICING_RATE_CLASSES = Object.freeze({
  STUDIO: 'studio',
  AGENT: 'agent',
  VIDGENIE: 'vidgenie',
});

export const EXPRESS_VIDEO_PRICING_DISTRIBUTION_PER_SECOND_BY_MODEL = Object.freeze(
  Object.fromEntries(
    Object.entries(EXPRESS_VIDEO_CREDITS_PER_SECOND_BY_MODEL)
      .map(([model, total]) => [
        model,
        Object.freeze({
          ...EXPRESS_VIDEO_FIXED_PRICING_COMPONENTS_PER_SECOND,
          video: total - EXPRESS_VIDEO_FIXED_COMPONENTS_TOTAL_PER_SECOND,
          total,
          optionalAddons: EXPRESS_VIDEO_OPTIONAL_ADDON_CREDITS_PER_SECOND,
        }),
      ]),
  ),
);

export function getExpressVideoCreditsPerSecond(model) {
  const modelKey = typeof model === 'string' ? model.trim().toUpperCase() : '';
  return EXPRESS_VIDEO_CREDITS_PER_SECOND_BY_MODEL[modelKey] ?? null;
}

// Agent creator pricing is intentionally separate from Studio stage pricing.
// Seedance 2.5 is billed at 60 credits/second in Agent and 50 credits/second
// in Studio.
export const AGENT_VIDEO_CREDITS_PER_SECOND_BY_MODEL = Object.freeze({
  'SEEDANCE2.5I2V': 60,
  'SEEDANCE2.5FLASHI2V': 60,
});

export function getAgentVideoCreditsPerSecond(model) {
  const modelKey = typeof model === 'string' ? model.trim().toUpperCase() : '';
  return AGENT_VIDEO_CREDITS_PER_SECOND_BY_MODEL[modelKey]
    ?? getExpressVideoCreditsPerSecond(model);
}

export function normalizeExpressVideoPricingRateClass(value) {
  const normalizedValue = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return normalizedValue === EXPRESS_VIDEO_PRICING_RATE_CLASSES.AGENT ||
    normalizedValue === EXPRESS_VIDEO_PRICING_RATE_CLASSES.VIDGENIE
    ? normalizedValue
    : EXPRESS_VIDEO_PRICING_RATE_CLASSES.STUDIO;
}

export function getExpressVideoCreditsPerSecondForRateClass(
  model,
  pricingRateClass = EXPRESS_VIDEO_PRICING_RATE_CLASSES.STUDIO,
) {
  const normalizedRateClass = normalizeExpressVideoPricingRateClass(pricingRateClass);
  return normalizedRateClass === EXPRESS_VIDEO_PRICING_RATE_CLASSES.AGENT ||
    normalizedRateClass === EXPRESS_VIDEO_PRICING_RATE_CLASSES.VIDGENIE
    ? getAgentVideoCreditsPerSecond(model)
    : getExpressVideoCreditsPerSecond(model);
}

export function getExpressVideoStageCreditsPerSecond(
  stageKey,
  model,
  pricingRateClass = EXPRESS_VIDEO_PRICING_RATE_CLASSES.STUDIO,
) {
  const normalizedStageKey = typeof stageKey === 'string' ? stageKey.trim().toLowerCase() : '';
  if (normalizedStageKey === 'ai_video_generation') {
    const totalCreditsPerSecond = getExpressVideoCreditsPerSecondForRateClass(
      model,
      pricingRateClass,
    );
    return Number.isFinite(totalCreditsPerSecond)
      ? Math.max(0, totalCreditsPerSecond - EXPRESS_VIDEO_NON_VIDEO_STAGE_CREDITS_PER_SECOND_TOTAL)
      : 0;
  }

  return EXPRESS_VIDEO_STAGE_CREDITS_PER_SECOND[normalizedStageKey] ?? 0;
}

export function getExpressVideoPricingDistributionPerSecondForRateClass(
  model,
  pricingRateClass = EXPRESS_VIDEO_PRICING_RATE_CLASSES.STUDIO,
) {
  const distribution = getExpressVideoPricingDistributionPerSecond(model);
  const total = getExpressVideoCreditsPerSecondForRateClass(model, pricingRateClass);
  if (!distribution || !Number.isFinite(total)) {
    return null;
  }
  return {
    ...distribution,
    video: Math.max(0, total - EXPRESS_VIDEO_NON_VIDEO_STAGE_CREDITS_PER_SECOND_TOTAL),
    total,
  };
}

export function getExpressVideoPricingDistributionPerSecond(model) {
  const modelKey = typeof model === 'string' ? model.trim().toUpperCase() : '';
  return EXPRESS_VIDEO_PRICING_DISTRIBUTION_PER_SECOND_BY_MODEL[modelKey] ?? null;
}
