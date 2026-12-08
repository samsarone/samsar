import { normalizeKlingModelKey, KLING_V4_DURATION_SECONDS } from '../utils/KlingModel.js';
// ModelPrices.js

import {
  EXPRESS_VIDEO_CREDITS_PER_SECOND_BY_MODEL,
  getExpressVideoPricingDistributionPerSecond,
} from './ExpressVideoPricingDistribution.js';

export const COSMOS3_SUPER_MODEL_KEY = 'COSMOS3SUPERI2V';
export const COSMOS3_SUPER_MAX_FRAMES = 189;
export const COSMOS3_SUPER_SHORT_DURATION_SECONDS = 5;
export const COSMOS3_SUPER_TARGET_MAX_DURATION_SECONDS = 8;
export const DEFAULT_COSMOS3_SUPER_FRAMES_PER_SECOND = 24;

const DURATION_UNIT_EPSILON = 0.0001;

export function getCosmos3SuperMaxDurationSeconds(framesPerSecond = DEFAULT_COSMOS3_SUPER_FRAMES_PER_SECOND) {
  const parsedFramesPerSecond = Number(framesPerSecond);
  const normalizedFramesPerSecond = Number.isFinite(parsedFramesPerSecond) && parsedFramesPerSecond > 0
    ? Math.round(parsedFramesPerSecond)
    : DEFAULT_COSMOS3_SUPER_FRAMES_PER_SECOND;
  return Math.min(COSMOS3_SUPER_TARGET_MAX_DURATION_SECONDS, COSMOS3_SUPER_MAX_FRAMES / normalizedFramesPerSecond);
}

export function getVideoModelDurationUnitsForFramesPerSecond(modelKey, framesPerSecond) {
  const modelType = VIDEO_MODEL_PRICES.find((model) => model.key === normalizeKlingModelKey(modelKey));
  const rawUnits = Array.isArray(modelType?.baseUnits) && modelType.baseUnits.length > 0
    ? modelType.baseUnits
    : modelType?.units;
  const sanitizedUnits = (Array.isArray(rawUnits) ? rawUnits : [5])
    .map((unit) => Number(unit))
    .filter((unit) => Number.isFinite(unit) && unit > 0);

  if (modelKey !== COSMOS3_SUPER_MODEL_KEY) {
    return [...new Set(sanitizedUnits.length > 0 ? sanitizedUnits : [5])].sort((a, b) => a - b);
  }

  const maxDurationSeconds = getCosmos3SuperMaxDurationSeconds(framesPerSecond);
  const cappedUnits = [COSMOS3_SUPER_SHORT_DURATION_SECONDS];
  if (Math.abs(maxDurationSeconds - COSMOS3_SUPER_SHORT_DURATION_SECONDS) > DURATION_UNIT_EPSILON) {
    cappedUnits.push(maxDurationSeconds);
  }

  return [...new Set(cappedUnits)].sort((a, b) => a - b);
}

export const IMAGE_MODEL_PRICES = [
  {
    key: 'GPTIMAGE2',
    isExpressModel: true,
    prices: [
      { aspectRatio: '1:1', price: 30 },
      { aspectRatio: '16:9', price: 30 },
      { aspectRatio: '9:16', price: 30 },
    ],
  },
  {
    key: 'IMAGEN4',
    isExpressModel: true,
    prices: [
      { aspectRatio: '1:1', price: 5 },
      { aspectRatio: '16:9', price: 5 },
      { aspectRatio: '9:16', price: 5 },
    ],
  },
  {
    key: 'SEEDREAM',
    isExpressModel: true,
    prices: [
      { aspectRatio: '1:1', price: 10 },
      { aspectRatio: '16:9', price: 15 },
      { aspectRatio: '9:16', price: 15 },
    ],
  },
  {
    key: 'NANOBANANAPRO',
    isExpressModel: true,
    prices: [
      { aspectRatio: '1:1', price: 15 },
      { aspectRatio: '16:9', price: 15 },
      { aspectRatio: '9:16', price: 15 },
    ],
  },
  {
    key: 'KLINGIMAGE4',
    isExpressModel: true,
    resolutions: ['720p'],
    // 720p output uses Fal's minimum 2K generation at $0.063/image,
    // plus 20%, at 100 credits/USD. Resizing does not change its base rate.
    prices: ['16:9', '9:16']
      .map((aspectRatio) => ({ aspectRatio, price: 7.56 })),
  },
]


export const IMAGE_EDIT_MODEL_PRICES = [
  {
    key: 'NANOBANANAPROEDIT',
    prices: [
      { aspectRatio: '1:1', price: 30 },
      { aspectRatio: '16:9', price: 30 },
      { aspectRatio: '9:16', price: 30 },
    ],
  },
  {
    key: 'GPTIMAGE2EDIT',
    prices: [
      { aspectRatio: '1:1', price: 30 },
      { aspectRatio: '16:9', price: 30 },
      { aspectRatio: '9:16', price: 30 },
    ],
  },
]


export const VIDEO_MODEL_PRICES = [
  {
    key: 'RUNWAYML',
    isExpressModel: false,
    isImageToVideoModel: true,
    isTextToVideoModel: true,
    prices: [
      { aspectRatio: '16:9', price: EXPRESS_VIDEO_CREDITS_PER_SECOND_BY_MODEL.RUNWAYML },
      { aspectRatio: '9:16', price: EXPRESS_VIDEO_CREDITS_PER_SECOND_BY_MODEL.RUNWAYML },
    ],
    pricingDistribution: getExpressVideoPricingDistributionPerSecond('RUNWAYML'),
    units: [5, 10],
  },
  {
    key: 'SORA2',
    isExpressModel: false,
    isImageToVideoModel: true,
    isTextToVideoModel: true,
    prices: [
      { aspectRatio: '16:9', price: 100 },
      { aspectRatio: '9:16', price: 100 },
    ],
    units: [8],
  },
  {
    key: 'SORA2PRO',
    isExpressModel: false,
    isImageToVideoModel: true,
    isTextToVideoModel: true,
    prices: [
      { aspectRatio: '16:9', price: 300 },
      { aspectRatio: '9:16', price: 300 },
    ],
    units: [8],
  },
  {
    key: 'CUSTOM_IMAGE_TO_VIDEO',
    name: 'Custom Image to Video',
    isExpressModel: true,
    isImageToVideoModel: true,
    isTextToVideoModel: false,
    prices: [],
    units: [5, 10],
  },
  {
    key: 'KLINGIMGTOVID4',
    isExpressModel: true,
    isImageToVideoModel: true,
    isTextToVideoModel: false,
    prices: [
      { aspectRatio: '1:1', price: EXPRESS_VIDEO_CREDITS_PER_SECOND_BY_MODEL.KLINGIMGTOVID4 },
      { aspectRatio: '16:9', price: EXPRESS_VIDEO_CREDITS_PER_SECOND_BY_MODEL.KLINGIMGTOVID4 },
      { aspectRatio: '9:16', price: EXPRESS_VIDEO_CREDITS_PER_SECOND_BY_MODEL.KLINGIMGTOVID4 },
    ],
    pricingDistribution: getExpressVideoPricingDistributionPerSecond('KLINGIMGTOVID4'),
    units: [...KLING_V4_DURATION_SECONDS],
  },
  {
    key: 'HAPPYWANI2V',
    name: 'HappyWan I2V',
    isExpressModel: true,
    isImageToVideoModel: true,
    isTextToVideoModel: false,
    prices: [
      { aspectRatio: '1:1', price: EXPRESS_VIDEO_CREDITS_PER_SECOND_BY_MODEL.HAPPYWANI2V },
      { aspectRatio: '16:9', price: EXPRESS_VIDEO_CREDITS_PER_SECOND_BY_MODEL.HAPPYWANI2V },
      { aspectRatio: '9:16', price: EXPRESS_VIDEO_CREDITS_PER_SECOND_BY_MODEL.HAPPYWANI2V },
    ],
    pricingDistribution: getExpressVideoPricingDistributionPerSecond('HAPPYWANI2V'),
    units: Array.from({ length: 44 }, (_, index) => index + 2),
  },
  {
    key: 'HAPPYHORSEI2V',
    name: 'Happy Horse 1.1 I2V',
    isExpressModel: false,
    isImageToVideoModel: true,
    isTextToVideoModel: false,
    prices: [
      { aspectRatio: '1:1', price: EXPRESS_VIDEO_CREDITS_PER_SECOND_BY_MODEL.HAPPYHORSEI2V },
      { aspectRatio: '16:9', price: EXPRESS_VIDEO_CREDITS_PER_SECOND_BY_MODEL.HAPPYHORSEI2V },
      { aspectRatio: '9:16', price: EXPRESS_VIDEO_CREDITS_PER_SECOND_BY_MODEL.HAPPYHORSEI2V },
    ],
    pricingDistribution: getExpressVideoPricingDistributionPerSecond('HAPPYHORSEI2V'),
    units: [5, 10, 15],
  },
  {
    key: 'HAILUO',
    isExpressModel: false,
    isImageToVideoModel: true,
    isTextToVideoModel: true,
    prices: [
      { aspectRatio: '16:9', price: 60 },
    ],
    units: [6, 10],
  },
  {
    key: 'HAILUOPRO',
    isExpressModel: false,
    isImageToVideoModel: true,
    isTextToVideoModel: true,
    prices: [
      { aspectRatio: '16:9', price: 100 },
    ],
    units: [6],
  },
  {
    key: 'SEEDANCEI2V',
    isExpressModel: false,
    isImageToVideoModel: true,
    isTextToVideoModel: false,
    prices: [
      { aspectRatio: '16:9', price: EXPRESS_VIDEO_CREDITS_PER_SECOND_BY_MODEL.SEEDANCEI2V },
      { aspectRatio: '9:16', price: EXPRESS_VIDEO_CREDITS_PER_SECOND_BY_MODEL.SEEDANCEI2V },
    ],
    pricingDistribution: getExpressVideoPricingDistributionPerSecond('SEEDANCEI2V'),
    units: [5, 10],
  },
  {
    key: 'SEEDANCE2.0I2V',
    name: 'Seedance 2.0 I2V',
    isExpressModel: true,
    isImageToVideoModel: true,
    isTextToVideoModel: false,
    standaloneOnly: true,
    providerBilled: true,
    isPerSecondPricing: true,
    prices: [
      { aspectRatio: '16:9', price: 150 },
      { aspectRatio: '9:16', price: 150 },
    ],
    pricingDistribution: getExpressVideoPricingDistributionPerSecond('SEEDANCE2.0I2V'),
    units: [5, 10, 15],
  },
  {
    key: 'SEEDANCE2.5I2V',
    name: 'Seedance 2.5 I2V',
    isExpressModel: true,
    isImageToVideoModel: true,
    isTextToVideoModel: false,
    providerBilled: true,
    isPerSecondPricing: true,
    prices: [
      { aspectRatio: '16:9', price: EXPRESS_VIDEO_CREDITS_PER_SECOND_BY_MODEL['SEEDANCE2.5I2V'] },
      { aspectRatio: '9:16', price: EXPRESS_VIDEO_CREDITS_PER_SECOND_BY_MODEL['SEEDANCE2.5I2V'] },
    ],
    pricingDistribution: getExpressVideoPricingDistributionPerSecond('SEEDANCE2.5I2V'),
    units: [5, 10, 15],
  },
  {
    key: 'SEEDANCE2.5FLASHI2V',
    name: 'Seedance 2.5 Flash I2V',
    isExpressModel: true,
    isImageToVideoModel: true,
    isTextToVideoModel: false,
    providerBilled: true,
    isPerSecondPricing: true,
    prices: [
      { aspectRatio: '16:9', price: EXPRESS_VIDEO_CREDITS_PER_SECOND_BY_MODEL['SEEDANCE2.5FLASHI2V'] },
      { aspectRatio: '9:16', price: EXPRESS_VIDEO_CREDITS_PER_SECOND_BY_MODEL['SEEDANCE2.5FLASHI2V'] },
    ],
    pricingDistribution: getExpressVideoPricingDistributionPerSecond('SEEDANCE2.5FLASHI2V'),
    units: Array.from({ length: 27 }, (_, index) => index + 4),
  },
  {
    key: 'VEO3.1I2V',
    isExpressModel: true,
    isImageToVideoModel: true,
    isTextToVideoModel: false,
    prices: [
      { aspectRatio: '16:9', price: EXPRESS_VIDEO_CREDITS_PER_SECOND_BY_MODEL['VEO3.1I2V'] },
      { aspectRatio: '9:16', price: EXPRESS_VIDEO_CREDITS_PER_SECOND_BY_MODEL['VEO3.1I2V'] },
    ],
    pricingDistribution: getExpressVideoPricingDistributionPerSecond('VEO3.1I2V'),
    units: [6, 8],
  },
  {
    key: 'VEO3.1I2VFAST',
    isExpressModel: true,
    isImageToVideoModel: true,
    isTextToVideoModel: false,
    prices: [
      { aspectRatio: '16:9', price: EXPRESS_VIDEO_CREDITS_PER_SECOND_BY_MODEL['VEO3.1I2VFAST'] },
      { aspectRatio: '9:16', price: EXPRESS_VIDEO_CREDITS_PER_SECOND_BY_MODEL['VEO3.1I2VFAST'] },
    ],
    pricingDistribution: getExpressVideoPricingDistributionPerSecond('VEO3.1I2VFAST'),
    units: [6, 8],
  },
  {
    key: COSMOS3_SUPER_MODEL_KEY,
    name: 'Nvidia Cosmos 3',
    isExpressModel: false,
    isImageToVideoModel: true,
    isTextToVideoModel: false,
    isPerSecondPricing: true,
    maxFrames: COSMOS3_SUPER_MAX_FRAMES,
    prices: [
      { aspectRatio: '16:9', price: 10 },
      { aspectRatio: '9:16', price: 10 },
    ],
    pricingDistribution: getExpressVideoPricingDistributionPerSecond('COSMOS3SUPERI2V'),
    baseUnits: [COSMOS3_SUPER_SHORT_DURATION_SECONDS, COSMOS3_SUPER_TARGET_MAX_DURATION_SECONDS],
    units: [5, getCosmos3SuperMaxDurationSeconds()],
  },

  // AI post-processing models still used in studio workflows
  {
    key: 'SYNCLIPSYNC',
    prices: [
      { aspectRatio: '1:1', price: 10 },
      { aspectRatio: '16:9', price: 10 },
      { aspectRatio: '9:16', price: 10 },
    ],
  },
  {
    key: 'LATENTSYNC',
    prices: [
      { aspectRatio: '1:1', price: 10 },
      { aspectRatio: '16:9', price: 10 },
      { aspectRatio: '9:16', price: 10 },
    ],
  },
  {
    key: 'KLINGLIPSYNC',
    prices: [
      { aspectRatio: '1:1', price: 10 },
      { aspectRatio: '16:9', price: 10 },
      { aspectRatio: '9:16', price: 10 },
    ],
  },
  {
    key: 'HUMMINGBIRDLIPSYNC',
    prices: [
      { aspectRatio: '1:1', price: 10 },
      { aspectRatio: '16:9', price: 10 },
      { aspectRatio: '9:16', price: 10 },
    ],
  },
  {
    key: 'CREATIFYLIPSYNC',
    prices: [
      { aspectRatio: '1:1', price: 10 },
      { aspectRatio: '16:9', price: 10 },
      { aspectRatio: '9:16', price: 10 },
    ],
  },
  {
    key: 'MMAUDIOV2',
    prices: [
      { aspectRatio: '1:1', price: 10 },
      { aspectRatio: '16:9', price: 10 },
      { aspectRatio: '9:16', price: 10 },
    ],
    units: [5, 10],
  },
  {
    key: 'MIRELOAI',
    prices: [
      { aspectRatio: '1:1', price: 10 },
      { aspectRatio: '16:9', price: 10 },
      { aspectRatio: '9:16', price: 10 },
    ],
    units: [5, 10],
  },
]


export const TTS_TYPES = [
  'OPENAI',
  'PLAYTS',
  'ELEVENLABS',
]

// to update all of thse

export const ASSISTANT_MODEL_PRICES = [
  {
    key: "gpt-6.2-astra",
    billing: "token_usage",
    get prices() {
      // Published provider USD / 1M tokens, converted at 100 credits/USD + 20%.
      const rates = [8, 0.4, 40];
      return ['input_tokens', 'cached_input_tokens', 'output_tokens'].map((operationType, index) => ({
        operationType,
        tokens: 1_000_000,
        price: rates[index] * 100 * 1.2,
      }));
    },
  },
  {
    key: "gemini-4-carbon",
    billing: "token_usage",
    get prices() {
      // Published provider USD / 1M tokens, converted at 100 credits/USD + 20%.
      const rates = Date.now() >= Date.UTC(2026, 11, 1) ? [4, 0.2, 20] : [2, 0.1, 10];
      return ['input_tokens', 'cached_input_tokens', 'output_tokens'].map((operationType, index) => ({
        operationType,
        tokens: 1_000_000,
        price: rates[index] * 100 * 1.2,
      }));
    },
  },
  {
    key: "gemini-4-neon",
    billing: "token_usage",
    get prices() {
      // Published provider USD / 1M tokens, converted at 100 credits/USD + 20%.
      const rates = [3, 0.15, 15];
      return ['input_tokens', 'cached_input_tokens', 'output_tokens'].map((operationType, index) => ({
        operationType,
        tokens: 1_000_000,
        price: rates[index] * 100 * 1.2,
      }));
    },
  }

]

export const THEME_MODEL_PRICES = [
  {
    prices: [
      {
        operationType: "query",
        tokens: 1,
        price: 1
      }
    ]
  }
]

export const TRANSLATION_MODEL_PRICES = [
  {
    prices: [
      {
        operationType: "line",
        tokens: 1,
        price: 1
      }
    ]
  }
];


export const PROMPT_GENERATION_MODEL_PRICES = [
  {
    prices: [
      {
        operationType: "line",
        tokens: 1,
        price: 1
      }
    ]
  }
]



export const SPEECH_MODEL_PRICES = [

  {
    key: "TTS",
    prices: [
      {
        operationType: "words",
        tokens: 1000,
        price: 1
      },
    ]
  },
  {
    key: "TTSHD",
    prices: [
      {
        operationType: "words",
        tokens: 400,
        price: 1
      },
    ]
  },
];


export const MUSIC_MODEL_PRICES = [
  {
    key: 'AUDIOCRAFT',
    prices: [
      {
        operationType: "generate_song",
        price: 2,
      }
    ]
  },
  {
    key: 'CASSETTEAI',
    prices: [
      {
        operationType: "generate_song",
        price: 5,
      }
    ]
  },
  {
    key: 'LYRIA3',
    prices: [
      {
        operationType: "generate_song",
        price: 2,
      }
    ]
  },
]
