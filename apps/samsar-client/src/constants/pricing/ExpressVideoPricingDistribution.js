const EXPRESS_VIDEO_FIXED_PRICING_COMPONENTS_PER_SECOND = Object.freeze({
  pipeline: 4,
  inference: 4,
  image_gen_edit: 2,
  speech: 2,
  music: 2,
  effects_and_lipsync: 2,
});

const EXPRESS_VIDEO_FIXED_COMPONENTS_TOTAL_PER_SECOND =
  Object.values(EXPRESS_VIDEO_FIXED_PRICING_COMPONENTS_PER_SECOND)
    .reduce((total, value) => total + value, 0);

export const EXPRESS_VIDEO_PRICING_RATE_CLASSES = Object.freeze({
  STUDIO: 'studio',
  AGENT: 'agent',
  VIDGENIE: 'vidgenie',
});

export const EXPRESS_VIDEO_CREDITS_PER_SECOND_BY_MODEL = Object.freeze({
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
  RUNWAYML: 30,
});

const EXPRESS_VIDEO_PRICING_DISTRIBUTION_PER_SECOND_BY_MODEL = Object.freeze(
  Object.fromEntries(
    Object.entries(EXPRESS_VIDEO_CREDITS_PER_SECOND_BY_MODEL)
      .map(([model, total]) => [
        model,
        Object.freeze({
          ...EXPRESS_VIDEO_FIXED_PRICING_COMPONENTS_PER_SECOND,
          video: total - EXPRESS_VIDEO_FIXED_COMPONENTS_TOTAL_PER_SECOND,
          total,
        }),
      ]),
  ),
);

export function getExpressVideoCreditsPerSecond(model) {
  const modelKey = typeof model === 'string' ? model.trim().toUpperCase() : '';
  return EXPRESS_VIDEO_CREDITS_PER_SECOND_BY_MODEL[modelKey] ?? null;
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
  const normalizedModel = typeof model === 'string' ? model.trim().toUpperCase() : '';
  const normalizedRateClass = normalizeExpressVideoPricingRateClass(pricingRateClass);
  if (
    (normalizedRateClass === EXPRESS_VIDEO_PRICING_RATE_CLASSES.AGENT ||
      normalizedRateClass === EXPRESS_VIDEO_PRICING_RATE_CLASSES.VIDGENIE) &&
    ['SEEDANCE2.5I2V', 'SEEDANCE2.5FLASHI2V'].includes(normalizedModel)
  ) {
    return 60;
  }
  return getExpressVideoCreditsPerSecond(model);
}

export function getExpressVideoPricingDistributionPerSecond(model) {
  const modelKey = typeof model === 'string' ? model.trim().toUpperCase() : '';
  return EXPRESS_VIDEO_PRICING_DISTRIBUTION_PER_SECOND_BY_MODEL[modelKey] ?? null;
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
    video: Math.max(0, total - EXPRESS_VIDEO_FIXED_COMPONENTS_TOTAL_PER_SECOND),
    total,
  };
}
