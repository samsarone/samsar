import { runGoogleGeminiRequest } from './GoogleGeminiRequest.js';
import { readFile } from 'node:fs/promises';

import { getGoogleAccessToken, getGoogleCloudConfig } from './GoogleADC.js';
import {
  DEFAULT_GEMINI_4_CARBON_VERTEX_MODEL,
  getProviderModelForInferenceModel,
} from './InferenceModels.js';
import { resolveLocalMediaReferencePath } from '../utils/MediaReferenceUtils.js';
import { buildGoogleGeminiDeveloperUrl, resolveGoogleGeminiTransport } from './GoogleGeminiTransport.js';

const DEFAULT_GEMINI_LOCATION = 'global';
const DEFAULT_IMAGE_MIME_TYPE = 'image/png';
const MAX_INLINE_IMAGE_BYTES = 7 * 1024 * 1024;
const DEFAULT_GEMINI_THINKING_LEVEL = 'HIGH';
const GEMINI_THINKING_LEVELS = new Set(['LOW', 'MEDIUM', 'HIGH']);

function normalizeString(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : '';
}

function isGemini4ReasoningProviderModel(value) {
  return /^gemini-4-(?:carbon|neon)(?:[.-]|$)/i.test(normalizeString(value));
}

function resolveGeminiLocation() {
  return (
    normalizeString(process.env.GOOGLE_GEMINI_LOCATION) ||
    normalizeString(process.env.GOOGLE_VERTEX_AI_LOCATION) ||
    DEFAULT_GEMINI_LOCATION
  );
}

function resolveGeminiModel(model) {
  return (
    normalizeString(getProviderModelForInferenceModel(model || DEFAULT_GEMINI_4_CARBON_VERTEX_MODEL)) ||
    normalizeString(process.env.GOOGLE_GEMINI_4_CARBON_MODEL) ||
    normalizeString(process.env.GOOGLE_GEMINI_4_ARGON_MODEL) ||
    normalizeString(process.env.GOOGLE_GEMINI_PRO_MODEL) ||
    DEFAULT_GEMINI_4_CARBON_VERTEX_MODEL
  );
}

function buildVertexGenerateContentUrl({ projectId, location, model }) {
  const host = location === 'global'
    ? 'aiplatform.googleapis.com'
    : `${location}-aiplatform.googleapis.com`;

  return `https://${host}/v1/projects/${encodeURIComponent(projectId)}/locations/${encodeURIComponent(location)}/publishers/google/models/${encodeURIComponent(model)}:generateContent`;
}

function parseDataUrl(dataUrl) {
  const match = typeof dataUrl === 'string'
    ? dataUrl.match(/^data:([^;,]+);base64,(.+)$/)
    : null;
  if (!match) {
    return null;
  }
  return { mimeType: match[1] || DEFAULT_IMAGE_MIME_TYPE, data: match[2] };
}

function getImageMimeType(reference) {
  const normalized = normalizeString(reference).split('?')[0].split('#')[0].toLowerCase();
  if (normalized.endsWith('.jpg') || normalized.endsWith('.jpeg')) return 'image/jpeg';
  if (normalized.endsWith('.webp')) return 'image/webp';
  if (normalized.endsWith('.gif')) return 'image/gif';
  if (normalized.endsWith('.avif')) return 'image/avif';
  return DEFAULT_IMAGE_MIME_TYPE;
}

async function buildInlineImagePart(imageUrl, options = {}) {
  const normalizedUrl = normalizeString(typeof imageUrl === 'string' ? imageUrl : imageUrl?.url);
  if (!normalizedUrl) {
    return null;
  }

  const dataImage = parseDataUrl(normalizedUrl);
  if (dataImage) {
    return { inlineData: { mimeType: dataImage.mimeType, data: dataImage.data } };
  }

  const resolveLocalPath = options.resolveLocalMediaPath || resolveLocalMediaReferencePath;
  const localPath = resolveLocalPath(normalizedUrl);
  if (localPath) {
    const buffer = await (options.readFileImpl || readFile)(localPath);
    if (buffer.length > MAX_INLINE_IMAGE_BYTES) {
      throw new Error('Image is too large for inline Gemini vision input.');
    }
    return {
      inlineData: {
        mimeType: getImageMimeType(localPath),
        data: buffer.toString('base64'),
      },
    };
  }

  const response = await (options.fetchImpl || globalThis.fetch)(normalizedUrl);
  if (!response.ok) {
    throw new Error(`Unable to fetch image for Gemini vision request: ${response.status}`);
  }

  const mimeType = response.headers.get('content-type')?.split(';')?.[0] || DEFAULT_IMAGE_MIME_TYPE;
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > MAX_INLINE_IMAGE_BYTES) {
    throw new Error('Image is too large for inline Gemini vision input.');
  }

  return { inlineData: { mimeType, data: buffer.toString('base64') } };
}

function stringifyTextContent(content) {
  if (typeof content === 'string') {
    return content;
  }

  if (!Array.isArray(content)) {
    return content == null ? '' : String(content);
  }

  return content
    .map((item) => {
      if (typeof item === 'string') return item;
      if ((item?.type === 'text' || item?.type === 'input_text') && typeof item.text === 'string') {
        return item.text;
      }
      return '';
    })
    .filter(Boolean)
    .join('\n');
}

async function normalizeContentParts(content, options = {}) {
  if (typeof content === 'string') {
    return content ? [{ text: content }] : [];
  }

  if (!Array.isArray(content)) {
    return content == null ? [] : [{ text: String(content) }];
  }

  const parts = [];
  for (const item of content) {
    if (typeof item === 'string') {
      parts.push({ text: item });
      continue;
    }
    if (!item || typeof item !== 'object') {
      continue;
    }
    if ((item.type === 'text' || item.type === 'input_text') && typeof item.text === 'string') {
      parts.push({ text: item.text });
      continue;
    }
    if ((item.type === 'image_url' && item.image_url) || (item.type === 'input_image' && item.image_url)) {
      const imagePart = await buildInlineImagePart(item.image_url, options);
      if (imagePart) {
        parts.push(imagePart);
      }
    }
  }
  return parts;
}

export async function buildGeminiContents(messages = [], options = {}) {
  const systemParts = [];
  const contents = [];

  for (const message of Array.isArray(messages) ? messages : []) {
    if (!message || typeof message !== 'object') {
      continue;
    }

    if (message.role === 'system' || message.role === 'developer') {
      const systemText = stringifyTextContent(message.content);
      if (systemText) {
        systemParts.push(systemText);
      }
      continue;
    }

    const parts = await normalizeContentParts(message.content, options);
    if (parts.length) {
      contents.push({
        role: message.role === 'assistant' || message.role === 'model' ? 'model' : 'user',
        parts,
      });
    }
  }

  return {
    systemInstruction: systemParts.length
      ? { parts: systemParts.map((text) => ({ text })) }
      : undefined,
    contents,
  };
}

function extractGeminiOutputText(response) {
  const parts = response?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) {
    return '';
  }
  return parts.map((part) => (typeof part?.text === 'string' ? part.text : '')).join('');
}

function normalizeGeminiThinkingLevel(value) {
  const normalized = normalizeString(value).toUpperCase().replace(/-/g, '_');
  if (GEMINI_THINKING_LEVELS.has(normalized)) return normalized;
  if (normalized === 'MINIMAL' || normalized === 'NONE') return 'LOW';
  return '';
}

function buildGenerationConfig(model = '') {
  if (!/^gemini-[34](?:[.-]|$)/.test(normalizeString(model))) return undefined;
  return {
    thinkingConfig: {
      thinkingLevel: normalizeGeminiThinkingLevel(process.env.GOOGLE_GEMINI_THINKING_LEVEL) || DEFAULT_GEMINI_THINKING_LEVEL,
    },
  };
}

export async function createGoogleGeminiChatCompletion(messages, inferenceModel, options = {}) {
  const transport = resolveGoogleGeminiTransport(resolveGeminiModel(inferenceModel));
  const { model } = transport;
  const location = resolveGeminiLocation();
  const config = transport.kind === 'developer' ? null : getGoogleCloudConfig();
  const projectId = normalizeString(config?.projectId);

  if (transport.kind === 'vertex' && !projectId) {
    throw new Error('Google Gemini inference requires GOOGLE_CLOUD_PROJECT or GOOGLE_PROJECT_ID.');
  }

  const { systemInstruction, contents } = await buildGeminiContents(messages);
  if (isGemini4ReasoningProviderModel(model)) {
    while (contents.at(-1)?.role === 'model') contents.pop();
  }
  if (!contents.length) {
    throw new Error('Google Gemini inference requires at least one user message.');
  }

  const token = transport.kind === 'developer' ? null : await getGoogleAccessToken(config);
  const generationConfig = buildGenerationConfig(model);
  const payload = await runGoogleGeminiRequest(transport.kind === 'developer'
    ? buildGoogleGeminiDeveloperUrl({ model })
    : buildVertexGenerateContentUrl({ projectId, location, model }), {
    method: 'POST',
    headers: {
      ...(transport.kind === 'developer'
        ? { 'x-goog-api-key': transport.apiKey }
        : { Authorization: `Bearer ${token}` }),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      ...(systemInstruction ? { systemInstruction } : {}),
      contents,
      ...(generationConfig ? { generationConfig } : {}),
    }),
  }, {
    fetchImpl: options.fetchImpl || globalThis.fetch,
    timeoutMs: options.timeout ?? options.timeoutMs, model, transport: transport.kind,
    sessionId: options.externalRequestContext?.sessionId,
    requestKey: options.externalRequestContext?.requestKey,
    logger: options.logger,
  });
  return {
    model,
    ...(transport.kind === 'developer' ? { samsarBilling: { adapter: 'google', region: 'global', api: 'developer' } } : {}),
    choices: [
      {
        index: 0,
        message: {
          role: 'assistant',
          content: extractGeminiOutputText(payload),
        },
      },
    ],
    usage: payload?.usageMetadata || null,
  };
}
