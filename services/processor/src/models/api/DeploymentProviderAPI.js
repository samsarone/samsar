import fetch from 'node-fetch';
import { GoogleAuth } from 'google-auth-library';

import User from '../../schema/User.js';
import { getDBConnectionString } from '../DBString.js';
import { resolveRequestActorFromAuthHeaders } from '../external/User.js';
import { getAlibabaQwenBaseURL } from '../../inference/AlibabaQwen.js';
import { isAlibabaQwenImage3ProCredentialEligible } from '../../consts/DockerProviderPriority.js';
import { validateFalCredential } from '../../utils/FalCredentialValidation.js';

const GOOGLE_CLOUD_SCOPE = 'https://www.googleapis.com/auth/cloud-platform';
const OPENROUTER_KEY_URL = 'https://openrouter.ai/api/v1/key';
const KIMI_MODELS_URL = 'https://api.moonshot.ai/v1/models';
const RUNWAY_ORGANIZATION_URL = 'https://api.dev.runwayml.com/v1/organization';

export const DEPLOYMENT_PROVIDER_CAPABILITIES = Object.freeze({
  samsar: {
    label: 'Samsar API Key',
    requiredFor: ['All models', 'All actions', 'moderation'],
    models: ['gpt-6.2-astra', 'gpt-6.1-sol', 'claude-opus-5.5', 'claude-fable-5.2', 'gemini-4-carbon', 'gemini-4-neon', 'QWEN3.8', 'KIMIK3', 'GPTIMAGE2.5', 'SEEDREAM', 'KLINGIMAGE4', 'WAN2.7PRO', 'RUNWAYML', 'VEO3.1I2V', 'HAPPYHORSEI2V', 'SEEDANCE2.5FLASHI2V', 'LYRIA3', 'OPENAI_TTS', 'GOOGLE_TTS', 'MMAUDIO', 'LATENT_SYNC'],
    actions: ['chat', 'assistant', 'moderation', 'image', 'video', 'audio', 'lip_sync', 'sound_effect'],
  },
  openai: {
    label: 'OpenAI',
    requiredFor: ['GPT 6.2 Astra', 'assistant', 'vision', 'moderation', 'OpenAI image', 'OpenAI TTS'],
    models: ['gpt-6.2-astra', 'gpt-6.1-sol', 'GPTIMAGE2.5', 'OPENAI_TTS'],
    actions: ['chat', 'assistant', 'moderation', 'image', 'audio'],
  },
  anthropic: {
    label: 'Anthropic',
    requiredFor: ['Claude Opus 5.5 inference, assistant, and vision'],
    models: ['claude-opus-5.5', 'claude-fable-5.2'],
    actions: ['chat', 'assistant'],
  },
  openrouter: {
    label: 'OpenRouter',
    requiredFor: ['GPT 6.2 Astra', 'Claude Opus 5.5', 'Gemini 4 Carbon', 'Gemini 4 Neon', 'Qwen 3.8 Max text and vision'],
    models: ['gpt-6.2-astra', 'gpt-6.1-sol', 'gemini-4-carbon', 'gemini-4-neon', 'QWEN3.8', 'claude-opus-5.5', 'claude-fable-5.2'],
    actions: ['chat', 'assistant'],
  },
  kimi: {
    label: 'Kimi',
    requiredFor: ['Kimi K3 inference', 'assistant', 'vision', 'structured output'],
    models: ['KIMIK3'],
    actions: ['chat', 'assistant'],
  },
  googleCloud: {
    label: 'Google Cloud',
    requiredFor: ['Gemini 4 Carbon', 'Gemini 4 Neon', 'moderation', 'Veo', 'Lyria', 'Google TTS'],
    models: ['gemini-4-carbon', 'gemini-4-neon', 'VEO3.1I2V', 'VEO3.1I2VFAST', 'LYRIA3', 'GOOGLE_TTS'],
    actions: ['chat', 'assistant', 'moderation', 'video', 'audio'],
  },
  alibabaCloud: {
    label: 'Alibaba Cloud',
    requiredFor: ['Qwen 3.8 Max inference', 'Qwen Image 3.0 Pro', 'Wan2.7 Pro image', 'HappyWan video'],
    models: ['QWEN3.8', 'QWENIMAGE3PRO', 'WAN2.7PRO', 'HAPPYWANI2V', 'HAPPYHORSEI2V'],
    actions: ['chat', 'assistant', 'image', 'video'],
  },
  fal: {
    label: 'FAL',
    requiredFor: ['FAL image models', 'Seedream 5.5 image', 'Wan2.7 Pro image', 'FAL audio models', 'Seedance 2.0 video', 'Seedance 2.5 video', 'Seedance 2.5 Flash video', 'HappyWan video', 'lip sync', 'sound effects'],
    models: ['NANOBANANA2', 'NANOBANANAPRO', 'SEEDREAM', 'KLINGIMAGE4', 'WAN2.7PRO', 'SEEDANCE2.0I2V', 'SEEDANCE2.5I2V', 'SEEDANCE2.5FLASHI2V', 'HAPPYWANI2V', 'HAPPYHORSEI2V', 'MMAUDIO', 'LATENT_SYNC'],
    actions: ['image', 'video', 'audio', 'lip_sync', 'sound_effect'],
  },
  runway: {
    label: 'RunwayML',
    requiredFor: ['Runway video generation', 'image-to-video'],
    models: ['RUNWAYML'],
    actions: ['video'],
  },
});

function normalizeString(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : '';
}

function getAlibabaEndpointType(value) {
  let hostname;
  try {
    hostname = new URL(value).hostname.toLowerCase();
  } catch {
    return 'unknown';
  }
  if (hostname.includes('token-plan')) {
    return 'token_plan';
  }
  if (hostname === 'coding.dashscope.aliyuncs.com' ||
    hostname === 'coding-intl.dashscope.aliyuncs.com') {
    return 'coding_plan';
  }
  return 'pay_as_you_go';
}

function getAlibabaKeyType(apiKey, baseUrl) {
  const endpointType = getAlibabaEndpointType(baseUrl);
  if (endpointType !== 'pay_as_you_go') {
    return endpointType;
  }
  return normalizeString(apiKey).startsWith('sk-sp-') ? 'plan' : 'pay_as_you_go';
}

function providerResult(provider, status, extra = {}) {
  return {
    provider,
    status,
    ok: status === 'valid' || status === 'format_valid',
    ...extra,
  };
}

export function buildAvailableDeploymentModels(providerStatus = {}) {
  const enabledProviders = Object.entries(providerStatus)
    .filter(([, value]) => Boolean(value?.ok || value === true))
    .map(([provider]) => provider);
  const enabledProviderSet = new Set(enabledProviders);
  const modelSet = new Set();
  const actionSet = new Set();

  for (const provider of enabledProviderSet) {
    const capability = DEPLOYMENT_PROVIDER_CAPABILITIES[provider];
    if (!capability) {
      continue;
    }
    capability.models.forEach((model) => {
      if (
        provider === 'alibabaCloud' &&
        model === 'QWENIMAGE3PRO' &&
        !isAlibabaQwenImage3ProCredentialEligible(providerStatus[provider])
      ) {
        return;
      }
      modelSet.add(model);
    });
    capability.actions.forEach((action) => actionSet.add(action));
  }

  return {
    providers: enabledProviders,
    models: [...modelSet].sort(),
    actions: [...actionSet].sort(),
  };
}

export async function validateSamsarApiKeyHeaders(headers = {}) {
  const authContext = await resolveRequestActorFromAuthHeaders(headers);
  await getDBConnectionString();

  const user = await User.findById(authContext.internalUserId)
    .select('email username displayName generationCredits')
    .lean();
  if (!user) {
    const error = new Error('User not found for API key.');
    error.status = 401;
    throw error;
  }

  return {
    valid: true,
    authType: authContext.authType,
    email: user.email || null,
    username: user.username || null,
    displayName: user.displayName || null,
    remainingCredits: Number(user.generationCredits) || 0,
  };
}

export async function validateDeploymentProviderCredentials(payload = {}) {
  const providerResults = {};

  if (normalizeString(payload.samsarApiKey || payload.samsar_api_key)) {
    providerResults.samsar = await validateSamsarApiKeyHeaders({
      authorization: `Bearer ${normalizeString(payload.samsarApiKey || payload.samsar_api_key)}`,
    }).then(
      (result) => providerResult('samsar', 'valid', result),
      (error) => providerResult('samsar', 'invalid', { message: error?.message || 'Invalid Samsar API key.' }),
    );
  }

  if (normalizeString(payload.openaiApiKey || payload.openai_api_key)) {
    providerResults.openai = await validateOpenAIKey(normalizeString(payload.openaiApiKey || payload.openai_api_key));
  }

  if (normalizeString(payload.anthropicApiKey || payload.anthropic_api_key)) {
    providerResults.anthropic = await validateAnthropicKey(
      normalizeString(payload.anthropicApiKey || payload.anthropic_api_key),
    );
  }

  if (normalizeString(payload.openrouterApiKey || payload.openrouter_api_key)) {
    providerResults.openrouter = await validateOpenRouterKey(
      normalizeString(payload.openrouterApiKey || payload.openrouter_api_key),
    );
  }

  if (normalizeString(payload.kimiK3ApiKey || payload.kimi_k3_api_key)) {
    providerResults.kimi = await validateKimiK3Key(
      normalizeString(payload.kimiK3ApiKey || payload.kimi_k3_api_key),
    );
  }

  const alibabaApiKey = normalizeString(
    payload.dashscopeApiKey ||
    payload.dashscope_api_key ||
    payload.alibabaCloudApiKey ||
    payload.alibaba_cloud_api_key ||
    payload.alibabaApiKey ||
    payload.alibaba_api_key ||
    payload.qwenApiKey ||
    payload.qwen_api_key,
  );
  if (alibabaApiKey) {
    providerResults.alibabaCloud = await validateAlibabaCloudKey({
      apiKey: alibabaApiKey,
      baseUrl:
        payload.dashscopeBaseUrl ||
        payload.dashscope_base_url ||
        payload.alibabaCloudBaseUrl ||
        payload.alibaba_cloud_base_url ||
        payload.qwenBaseUrl ||
        payload.qwen_base_url,
      apiHost:
        payload.alibabaApiHost ||
        payload.alibaba_api_host,
    });
  }

  if (normalizeString(payload.runwayApiKey || payload.runway_api_key)) {
    providerResults.runway = await validateRunwayKey(normalizeString(payload.runwayApiKey || payload.runway_api_key));
  }

  if (normalizeString(payload.falApiKey || payload.fal_api_key)) {
    providerResults.fal = await validateFalKey({
      apiKey: normalizeString(payload.falApiKey || payload.fal_api_key),
    });
  }

  const googleCredentials =
    payload.googleCredentialsJson ||
    payload.google_credentials_json ||
    payload.googleCredentialsJsonB64 ||
    payload.google_credentials_json_b64;
  if (normalizeString(googleCredentials)) {
    providerResults.googleCloud = await validateGoogleCloudCredentials({
      rawCredentials: normalizeString(googleCredentials),
      isBase64: Boolean(payload.googleCredentialsJsonB64 || payload.google_credentials_json_b64),
      projectId: payload.googleProjectId || payload.google_project_id,
    });
  }

  return {
    providers: providerResults,
    available: buildAvailableDeploymentModels(providerResults),
  };
}

export async function validateAnthropicKey(apiKey, { fetchImpl = fetch } = {}) {
  try {
    const response = await fetchImpl('https://api.anthropic.com/v1/models/claude-opus-5-5', {
      method: 'GET',
      headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
    });
    if (!response.ok) return providerResult('anthropic', 'invalid', { message: 'Anthropic could not verify Claude Opus 5.5 access.' });
    return providerResult('anthropic', 'valid');
  } catch (error) {
    return providerResult('anthropic', 'error', { message: error?.message || 'Anthropic validation failed.' });
  }
}

async function validateOpenAIKey(apiKey) {
  try {
    const response = await fetch('https://api.openai.com/v1/models', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
    });

    if (!response.ok) {
      return providerResult('openai', 'invalid', {
        statusCode: response.status,
        message: 'OpenAI rejected the API key.',
      });
    }

    return providerResult('openai', 'valid');
  } catch (error) {
    return providerResult('openai', 'error', {
      message: error?.message || 'Unable to validate OpenAI API key.',
    });
  }
}

export async function validateOpenRouterKey(apiKey, { fetchImpl = fetch } = {}) {
  try {
    const response = await fetchImpl(OPENROUTER_KEY_URL, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
    });
    if (!response.ok) {
      const authenticationFailure = response.status === 401 || response.status === 403;
      return providerResult('openrouter', authenticationFailure ? 'invalid' : 'error', {
        statusCode: response.status,
        message: authenticationFailure
          ? 'OpenRouter rejected the API key.'
          : `OpenRouter key validation failed with status ${response.status}.`,
      });
    }

    const body = await response.json().catch(() => null);
    if (!body?.data || typeof body.data !== 'object' || Array.isArray(body.data)) {
      return providerResult('openrouter', 'invalid', {
        statusCode: response.status,
        message: 'OpenRouter returned an invalid key-validation response.',
      });
    }
    if (body.data.is_management_key === true) {
      return providerResult('openrouter', 'invalid', {
        statusCode: response.status,
        message: 'OpenRouter management keys cannot be used for inference.',
      });
    }

    return providerResult('openrouter', 'valid');
  } catch (error) {
    return providerResult('openrouter', 'error', {
      message: error?.message || 'Unable to validate OpenRouter API key.',
    });
  }
}

export async function validateKimiK3Key(apiKey, { fetchImpl = fetch } = {}) {
  try {
    const response = await fetchImpl(KIMI_MODELS_URL, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
    });
    if (!response.ok) {
      const authenticationFailure = response.status === 401 || response.status === 403;
      return providerResult('kimi', authenticationFailure ? 'invalid' : 'error', {
        statusCode: response.status,
        message: authenticationFailure
          ? 'Kimi rejected the API key.'
          : `Kimi key validation failed with status ${response.status}.`,
      });
    }
    return providerResult('kimi', 'valid');
  } catch (error) {
    return providerResult('kimi', 'error', {
      message: error?.message || 'Unable to validate Kimi API key.',
    });
  }
}

async function validateAlibabaCloudKey({ apiKey, baseUrl, apiHost }) {
  const normalizedBaseUrl = getAlibabaQwenBaseURL({
    DASHSCOPE_BASE_URL: baseUrl,
    ALIBABA_API_HOST: apiHost,
  });
  const endpointType = getAlibabaEndpointType(normalizedBaseUrl);
  const keyType = getAlibabaKeyType(apiKey, normalizedBaseUrl);
  return providerResult('alibabaCloud', 'format_valid', {
    validationMode: 'format_only',
    billingMode: keyType,
    keyType,
    endpointType,
    baseUrl: normalizedBaseUrl,
    message:
      'Alibaba Cloud Model Studio does not expose a zero-cost key introspection endpoint; the key will be verified on first inference request.',
  });
}

async function validateRunwayKey(apiKey) {
  try {
    const response = await fetch(RUNWAY_ORGANIZATION_URL, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'X-Runway-Version': '2024-11-06',
      },
    });

    if (!response.ok) {
      return providerResult('runway', 'invalid', {
        statusCode: response.status,
        message: 'Runway rejected the API key.',
      });
    }

    return providerResult('runway', 'valid');
  } catch (error) {
    return providerResult('runway', 'error', {
      message: error?.message || 'Unable to validate Runway API key.',
    });
  }
}

export async function validateFalKey({ apiKey }, options = {}) {
  return validateFalCredential(apiKey, options);
}

async function validateGoogleCloudCredentials({ rawCredentials, isBase64 = false, projectId }) {
  try {
    const decodedCredentials = isBase64
      ? Buffer.from(rawCredentials, 'base64').toString('utf8')
      : rawCredentials;
    const credentials = JSON.parse(decodedCredentials);
    const auth = new GoogleAuth({
      credentials,
      projectId: normalizeString(projectId) || credentials.project_id,
      scopes: [GOOGLE_CLOUD_SCOPE],
    });
    const client = await auth.getClient();
    const tokenResponse = await client.getAccessToken();
    const token = typeof tokenResponse === 'string' ? tokenResponse : tokenResponse?.token;
    if (!token) {
      return providerResult('googleCloud', 'invalid', {
        message: 'Google credentials did not produce an access token.',
      });
    }
    return providerResult('googleCloud', 'valid', {
      projectId: normalizeString(projectId) || credentials.project_id || null,
      clientEmail: credentials.client_email || null,
    });
  } catch (error) {
    return providerResult('googleCloud', 'invalid', {
      message: error?.message || 'Unable to validate Google Cloud credentials.',
    });
  }
}
