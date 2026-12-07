import { createSolResponsesCompletion } from './OpenAIResponsesAdapter.js';
import { isGPTModel, supportsInferenceEffort, getReasoningModelBase, resolveInferenceEffort } from './ReasoningModels.js';




import OpenAI from "openai";
import { createAnthropicChatCompletion, isClaudeModel } from './AnthropicChatAdapter.js';
import { usesLocalAnthropicVisionImages } from './AnthropicVisionImages.js';
import crypto from "crypto";

import { z } from "zod";
import { zodResponseFormat } from "openai/helpers/zod";
import {
  GPT_56_SOL_INFERENCE_MODEL,
  getGPT56SolReasoningEffort,
  createGoogleGeminiChatCompletion,
  isGeminiInferenceModel,
  isKimiInferenceModel,
  isQwenInferenceModel,
  normalizeInferenceModel,
} from './GoogleGemini.js';
import { createAlibabaQwenChatCompletion } from './AlibabaQwen.js';
import { createKimiK3ChatCompletion } from './KimiK3.js';
import { recordProviderUsageLog } from './ProviderUsageAudit.js';
import {
  DOCKER_INFERENCE_PROVIDER,
  createSamsarExternalChatCompletion,
  runInferenceWithConfiguredAdapters,
  shouldUseGenblazeInference,
  shouldUseOpenRouterInference,
  shouldUseSamsarExternalInference,
  getAvailableDefaultInferenceModel,
  getRequiredDefaultInferenceModel,
} from './SamsarExternalInferenceAdapter.js';
import { normalizeProviderMediaUrl } from '../AWS.js';
import { normalizeProviderMediaPayload } from './ProviderMediaPayload.js';

let openaiClient = null;
let openaiClientApiKey = '';

function getOpenAIClient() {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error('OPENAI_API_KEY is required for native OpenAI inference.');
  }
  if (!openaiClient || openaiClientApiKey !== apiKey) {
    openaiClient = new OpenAI({ apiKey });
    openaiClientApiKey = apiKey;
  }
  return openaiClient;
}


function getAuditHash(value) {
  try {
    return crypto.createHash('sha1').update(JSON.stringify(value)).digest('hex').slice(0, 12);
  } catch {
    return `${Date.now()}`;
  }
}

async function recordInferenceProviderUsage({
  messageList,
  modelName,
  provider,
  response,
  auditContext = {},
}) {
  const requestType = auditContext.requestType || 'narrative_inference';
  const localRequestId =
    auditContext.localRequestId ||
    auditContext.layerId ||
    auditContext.sessionId;
  const providerRequestId = response?.id || response?.data?.id || '';

  await recordProviderUsageLog({
    payload: auditContext,
    userId: auditContext.userId,
    sessionId: auditContext.sessionId,
    layerId: auditContext.layerId,
    localRequestId,
    providerRequestId,
    idempotencyKey: [
      'samsar_ai_video_layer_generator',
      localRequestId,
      requestType,
      provider,
      modelName,
      providerRequestId || getAuditHash(messageList),
      Date.now(),
    ].filter(Boolean).join(':'),
    requestType,
    callType: requestType,
    provider,
    model: modelName,
    source: auditContext.source || 'ai_video_inference',
    service: 'samsar_ai_video_layer_generator',
    status: 'requested',
    metadata: {
      messageCount: Array.isArray(messageList) ? messageList.length : undefined,
      sourceTask: auditContext.sourceTask,
    },
  });
}


const textWordCustomAnimations = [
  'bleeding',
  'glowing',
  'throbbing',
  'shimmering',
  'wobbling',
  'rising',
  'none'
];




export async function createTextToVideoPromptFromLayerPrompt(startingPrompt, startingImageDescription,
  endingImageDescription, userInferenceModel = getAvailableDefaultInferenceModel(), useShortFormPrompt = true, indexData, videoTone = 'grounded', auditContext = {}) {

  const { isStartScene, isEndScene } = indexData;

  let userPrompt = `Scene action: ${startingPrompt}`;

  if (startingImageDescription) {
    userPrompt += `\n Starting frame description: ${startingImageDescription}`;
  }

  if (endingImageDescription) {
    userPrompt += `\n Ending frame description: ${endingImageDescription}`;
  }

  let promptLength;
  if (useShortFormPrompt) {
    promptLength = '2-3 lines maximum 250-300 characters,';
  } else {
    promptLength = '4-5 lines maximum 500-600 characters';
  }

  let systemPrompt;

  if (videoTone === 'grounded') {

    systemPrompt = `
You are a filmmaking assistant for a generative video tool that produces **simple, grounded, educational** animations.

Write a **system prompt** of no more than ${promptLength} words that tells the model how to create a smooth transition beginning from the starting frame.

• Use only basic, straightforward camera moves and transitions—no advanced or flashy techniques.  
• Base every action on the starting frame (e.g., “character walks toward camera”) so the motion feels natural and coherent.  
• Do **not** add new characters, props, or anachronistic objects; preserve strict historical and contextual accuracy.  
• If helpful, repeat key thematic words from the scene prompt, but never introduce anything out of place.  
• Refer to characters with generic descriptors (“teacher,” “mechanic”)—omit names, places, trademarks, or copyrighted terms.  
• Use clear, everyday language; avoid technical jargon or complicated vocabulary.  
• Output *only* the finished system prompt text—no prefixes like “Prompt:” or extra commentary.
`;



  } else {

    systemPrompt = `You are a filmmaking assistant for a generative video tool.
Given the scene prompt and the descriptions for the starting and ending frames, 
create a concise text-to-video prompt in ${promptLength} that effectively transitions between the described frames.
Use the provided Starting frame description to guide character movements with reference to the camera (e.g., moving toward or away) and ensure the transition is smooth and coherent.
Ensure to add instructions to not introduce any new characters or elements in the scene.
Do not introduce any new or out-of-place objects, people, items, or anachronistic elements; maintain strict period and contextual accuracy based on the scene prompt and image descriptions.
Ensure that the transition is in accordance with the contextual details provided in the scene prompt.
Consider contextual and historical accuracy when transitioning between the scenes.
Use the starting image, ending image, and scene prompt to determine the transition and action, including any relevant keywords to reinforce the theme if needed.
Refer to characters using general descriptors; avoid specific names, descriptions, locations, proper nouns, copyrighted material, or trademarks.
Use simple language and avoid complicated terminology.
Provide the prompt directly without any prefixes like 'Prompt:'.
`;
  }

  if (isStartScene) {
    systemPrompt +=
      `Since this is the first scene, begin with a brief establishing camera shot or an introduction to the environment.
Emphasize how the camera enters or focuses on the setting to start the scene.`;
  }




  const messageList = [
    {
      "role": "developer",
      "content": systemPrompt
    },
    {
      "role": "user",
      "content": userPrompt
    },

  ];

  try {
    const responseData = await sendAssistantMessageRequest(messageList, userInferenceModel, auditContext);


    return responseData.content;
  } catch (err) {
    return null;
  }
}


function getTextToVideoSystemPromptForStartingLayerPrompt(videoTone, promptLength) {
  let systemPrompt = `You are a filmmaking assistant for an image-to-video generation tool.
Create a concise prompt in ${promptLength} that animates the starting frame according to the scene action and camera transition.
Use the starting frame description to guide subject motion, camera movement, and scene continuity.
Do not introduce new characters, props, text, or out-of-context elements.
Use generic descriptors and plain language.
Output only the finished prompt text, with no prefix or commentary.
`;

  if (videoTone === 'grounded') {
    systemPrompt = `
You are a filmmaking assistant for a grounded image-to-video generation tool.
Create a concise prompt in ${promptLength} that animates the starting frame according to the scene action.
Use minimal camera movement and realistic, physics-aware subject/object motion.
Preserve existing characters, objects, text, diagrams, and context; do not add, remove, duplicate, or distort elements.
Show the requested action in the correct scene context with coherent world interaction.
`;
  }

  systemPrompt += `Use generic terms for people and avoid names, places, brands, or IP.
Use clear, everyday language.
Do not add extra text or infographics beyond what is already present in the starting image.
Output only the finished prompt text, without any prefix or commentary.`;

  return systemPrompt;
}

function getMotionContinuityInstruction(indexData = {}) {
  const { isStartScene = false, isEndScene = false } = indexData;
  if (isStartScene && isEndScene) {
    return `\nTreat this as a self-contained shot: let motion begin naturally from the starting frame and resolve cleanly within the scene.`;
  }
  if (isStartScene) {
    return `\nTreat this as the opening shot: let motion emerge naturally from the starting frame and ease into the action.`;
  }
  if (isEndScene) {
    return `\nTreat this as the closing shot: let motion resolve naturally and finish cleanly without introducing a new action beat.`;
  }
  return `\nTreat this as a continuation shot: preserve motion continuity across camera, subjects, and layered elements, and avoid opening on a static hold unless the scene prompt explicitly calls for stillness.`;
}


export async function createTextToVideoPromptFromStartingLayerPrompt(
  startingPrompt,
  startingImageDescription,
  userInferenceModel = getAvailableDefaultInferenceModel(),
  useShortFormPrompt = true,
  isSpeakerTransition = false,
  indexData,
  videoTone = 'grounded',
  cameraTransitionLayer = null,
  auditContext = {}
) {
  const promptLength = '4-5 lines maximum 500-600 characters';

  let userPrompt = `Scene action: ${startingPrompt}`;
  if (startingImageDescription) {
    userPrompt += `\n Starting frame description: ${startingImageDescription}`;
  }

  let systemPrompt = getTextToVideoSystemPromptForStartingLayerPrompt(
    videoTone,
    promptLength
  );
  systemPrompt += getMotionContinuityInstruction(indexData);

  if (cameraTransitionLayer) {
    systemPrompt += `\nUse the provided camera transition as a guide for the camera movement.`;
    userPrompt += `\nCamera transition: ${cameraTransitionLayer}`;
  }

  if (isSpeakerTransition) {
    systemPrompt += `\nMaintain focus on the most prominent character throughout the scene.`;
  }


  const baseMessages = [
    { role: 'developer', content: systemPrompt },
    { role: 'user', content: userPrompt }
  ];

  const MAX_CHARS = 900;
  const MAX_RETRIES = 3;

  try {
    let attempt = 0;
    let responseData;

    // Clone the base messages so we can append extra system notes on retries
    const messageList = [...baseMessages];

    while (attempt < MAX_RETRIES) {
      responseData = await sendAssistantMessageRequest(
        messageList,
        userInferenceModel,
        {
          ...auditContext,
          sourceTask: auditContext.sourceTask || 'text_to_video_prompt',
        }
      );

      if (!responseData?.content) return null;
      if (responseData.content.length <= MAX_CHARS) {
        return responseData.content;
      }

      // Instruct the model to shorten the next answer
      messageList.push({
        role: 'system',
        content: `Your previous reply was ${responseData.content.length} characters. Please rewrite it in ≤${MAX_CHARS} characters without losing essential detail.`
      });

      attempt += 1;
    }

    // All attempts exceeded the limit
    return null;
  } catch (err) {
    return null;
  }
}



export async function getTransitionListForLayerSceneDescriptions(layerSceneDescriptions, userInferenceModel = getAvailableDefaultInferenceModel(), auditContext = {}) {

  const layerSceneDescriptionsString = layerSceneDescriptions.join('\n\n');



  const systemPrompt = `You are a camera transition assistant tool for a generative video production tool.
  Provided a list of scenes as their starting frame description , give a short 1 line camera transition movement for each scene.
  The transitions should follow smoothly as a professional camera man would do to create a professional cinematic video.
  Prefer natural, stable camera movement unless the scene explicitly requests stylized motion.
  Give one transition for each scene, the output should be a list of transitions, each in a newline, each transition should be a single line description of the camera movement without any line numbers or formatting strings.`;


  const messageList = [
    {
      "role": "system",
      "content": systemPrompt
    },
    {
      "role": "user",
      "content": layerSceneDescriptionsString
    }
  ];

  try {
    const responseData = await sendAssistantMessageRequest(messageList, userInferenceModel, {
      ...auditContext,
      sourceTask: auditContext.sourceTask || 'camera_transition_prompt',
    });
    return responseData.content;
  }
  catch (err) {
    return null;
  }

  

}

export async function getAccentForText(text, auditContext = {}) {

  const textAnimationOptions = textWordCustomAnimations.join(', ');
  const systemPrompt = `You are a subtitle and transctiption assistant for a video production tool.
   Given a text prompt, determine the accent that best suits the emotion of the text from a list of accents.
  Here is the list of possible accents ${textAnimationOptions}.
  Provide the accent as a single word response.`;

  const messageList = [
    {
      "role": "system",
      "content": systemPrompt
    },
    {
      "role": "user",
      "content": text
    },

  ];

  try {
    const inferenceModel = auditContext.inferenceModel ||
      getAvailableDefaultInferenceModel();
    const responseData = await sendAssistantMessageRequest(messageList, inferenceModel, auditContext);

    return responseData.content;
  } catch (err) {
    return null;
  }
}

function isExternalInferenceProvider(provider) {
  return provider === DOCKER_INFERENCE_PROVIDER.OPENROUTER ||
    provider === DOCKER_INFERENCE_PROVIDER.GMICLOUD ||
    provider === DOCKER_INFERENCE_PROVIDER.SAMSAR;
}

function resolveExternalInferenceProvider(request, provider = '') {
  if (isExternalInferenceProvider(provider)) {
    return provider;
  }
  if (shouldUseGenblazeInference(request)) {
    return DOCKER_INFERENCE_PROVIDER.GMICLOUD;
  }
  return shouldUseOpenRouterInference(request)
    ? DOCKER_INFERENCE_PROVIDER.OPENROUTER
    : DOCKER_INFERENCE_PROVIDER.SAMSAR;
}

async function dispatchAssistantMessageRequest(request, provider = '') {
  const modelName = getModelNameForInferenceModel(request?.model);
  const messageList = Array.isArray(request?.messages) ? request.messages : [];

  if (
    isExternalInferenceProvider(provider) ||
    (!provider && shouldUseSamsarExternalInference(request))
  ) {
    const response = await createSamsarExternalChatCompletion(request);
    return {
      response,
      message: response.choices[0].message,
      provider: resolveExternalInferenceProvider(request, provider),
      auditModelName: modelName,
    };
  }

  if (isClaudeModel(modelName)) {
    const response = await createAnthropicChatCompletion(usesLocalAnthropicVisionImages()
      ? request
      : await normalizeProviderMediaPayload(request, normalizeProviderMediaUrl));
    return {
      response,
      message: response.choices[0].message,
      provider: DOCKER_INFERENCE_PROVIDER.ANTHROPIC,
      auditModelName: modelName,
    };
  }

  if (isGeminiInferenceModel(modelName)) {
    if (request.response_format) throw new Error('Structured speaker selection is not supported by the native Gemini adapter.');
    const response = await createGoogleGeminiChatCompletion(messageList, modelName);
    return {
      response,
      message: response,
      provider: DOCKER_INFERENCE_PROVIDER.GOOGLE_CLOUD,
      auditModelName: modelName,
    };
  }

  if (isQwenInferenceModel(modelName)) {
    const response = await createAlibabaQwenChatCompletion(request);
    return {
      response,
      message: response.choices[0].message,
      provider: DOCKER_INFERENCE_PROVIDER.ALIBABA_CLOUD,
      auditModelName: response?.model || modelName,
    };
  }

  if (isKimiInferenceModel(modelName)) {
    const response = await createKimiK3ChatCompletion(request);
    return {
      response,
      message: response.choices[0].message,
      provider: DOCKER_INFERENCE_PROVIDER.KIMI,
      auditModelName: modelName,
    };
  }

  if (isGPTModel(modelName)) {
    const providerPayload = await normalizeProviderMediaPayload(
      { messages: messageList },
      normalizeProviderMediaUrl,
    );
    const response = await getOpenAIClient().post('/responses', {
      body: {
        model: getReasoningModelBase(modelName),
        input: normalizeMessagesForResponses(providerPayload.messages),
        ...(request.response_format?.type === 'json_schema' ? { text: { format: { type: 'json_schema', ...request.response_format.json_schema } } } : {}),
        reasoning: {
          effort: getGPT56SolReasoningEffort(
            request?.model,
            request?.reasoning?.effort || request?.reasoning_effort,
          ),
        },
      },
      maxRetries: 0,
    });
    return {
      response,
      message: {
        role: 'assistant',
        content: extractResponsesOutputText(response),
      },
      provider: DOCKER_INFERENCE_PROVIDER.OPENAI,
      auditModelName: modelName,
    };
  }

  const nativePayload = await normalizeProviderMediaPayload({
    messages: messageList,
    model: modelName,
    ...(request.response_format ? { response_format: request.response_format } : {}),
  }, normalizeProviderMediaUrl);
  const response = await getOpenAIClient().chat.completions.create(nativePayload, {
    maxRetries: 0,
  });
  return {
    response,
    message: response.choices[0].message,
    provider: DOCKER_INFERENCE_PROVIDER.OPENAI,
    auditModelName: modelName,
  };
}

async function dispatchStructuredMessageRequest(request, provider = '') {
  if (
    isExternalInferenceProvider(provider) ||
    (!provider && shouldUseSamsarExternalInference(request))
  ) {
    return createSamsarExternalChatCompletion(request);
  }
  if (isClaudeModel(request?.model)) {
    return createAnthropicChatCompletion(usesLocalAnthropicVisionImages()
      ? request
      : await normalizeProviderMediaPayload(request, normalizeProviderMediaUrl));
  }
  if (isQwenInferenceModel(request?.model)) {
    return createAlibabaQwenChatCompletion(request);
  }
  if (isKimiInferenceModel(request?.model)) {
    return createKimiK3ChatCompletion(request);
  }

  const {
    authorization: _authorization,
    bypassSamsarExternalInference: _bypassSamsarExternalInference,
    samsarExternalInference: _samsarExternalInference,
    ...nativePayload
  } = request || {};
  const providerPayload = await normalizeProviderMediaPayload(nativePayload, normalizeProviderMediaUrl);
  if (getReasoningModelBase(request.model) === 'gpt-6.1-sol') {
    return createSolResponsesCompletion(getOpenAIClient(), providerPayload, { maxRetries: 0 });
  }
  return getOpenAIClient().chat.completions.create({
    ...providerPayload,
    ...(isGPTModel(request.model) ? { model: getReasoningModelBase(request.model) } : {}),
  }, { maxRetries: 0 });
}

export async function sendAssistantMessageRequest(messageList, userInferenceModel = getAvailableDefaultInferenceModel(), auditContext = {}, responseFormat = undefined) {


  const modelName = getModelNameForInferenceModel(userInferenceModel);
  const reasoningEffort = supportsInferenceEffort(modelName)
    ? getGPT56SolReasoningEffort(
      userInferenceModel,
      auditContext.effort || auditContext.inferenceEffort ||
        auditContext.selectedInferenceEffort ||
        auditContext.reasoningEffort ||
        auditContext.reasoning_effort,
    )
    : undefined;

  try {
    const selectedInferenceModelAuthorization =
      auditContext.selectedInferenceModelAuthorization ||
      auditContext.inferenceModelAuthorization ||
      auditContext.authorization;
    const basePayload = {
      model: modelName,
      messages: messageList,
      ...(responseFormat ? { response_format: responseFormat } : {}),
      ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
      ...(selectedInferenceModelAuthorization
        ? { authorization: selectedInferenceModelAuthorization }
        : {}),
    };

    const result = await runInferenceWithConfiguredAdapters(
      basePayload,
      (provider, request) => dispatchAssistantMessageRequest(request, provider),
    );
    await recordInferenceProviderUsage({
      messageList,
      modelName: result.auditModelName || modelName,
      provider: result.provider,
      response: result.response,
      auditContext,
    });
    return result.message;
  } catch (error) {
    let errorString = 'An error occurred while sending the message. Please try again with a different message.'
    const wrappedError = new Error(errorString, { cause: error });
    if (Array.isArray(error?.attemptedInferenceAdapters)) {
      wrappedError.attemptedInferenceAdapters = error.attemptedInferenceAdapters;
    }
    throw wrappedError;
  }

}


export async function sendAssistantStructuredMessageRequest(
  messageList,
  userInferenceModel = getAvailableDefaultInferenceModel(),
  auditContext = {},
) {


  const ScreenplayTransitionExtraction = z.object({
    useEndFrame: z.boolean()
  });

  const selectedInferenceModel = getModelNameForInferenceModel(userInferenceModel);
  try {
    const selectedInferenceModelAuthorization =
      auditContext.selectedInferenceModelAuthorization ||
      auditContext.inferenceModelAuthorization ||
      auditContext.authorization;
    const payload = {
      messages: messageList,
      model: isQwenInferenceModel(selectedInferenceModel) ||
        isKimiInferenceModel(selectedInferenceModel) ||
        isClaudeModel(selectedInferenceModel) || isGPTModel(selectedInferenceModel)
        ? selectedInferenceModel
        : "gpt-6.2-astra",
      response_format: zodResponseFormat(ScreenplayTransitionExtraction, "screenplay_transition_extraction"),
      ...(supportsInferenceEffort(selectedInferenceModel) ? {
        reasoning_effort: resolveInferenceEffort(selectedInferenceModel,
          auditContext.effort || auditContext.inferenceEffort || auditContext.selectedInferenceEffort ||
          auditContext.reasoningEffort || auditContext.reasoning_effort),
      } : {}),
      ...(selectedInferenceModelAuthorization
        ? { authorization: selectedInferenceModelAuthorization }
        : {}),
    };
    const response = await runInferenceWithConfiguredAdapters(
      payload,
      (provider, request) => dispatchStructuredMessageRequest(request, provider),
    );
    const messageContent = response.choices[0].message.content;

    const parsedMessage = JSON.parse(messageContent);

    return parsedMessage;
  } catch (error) {


    console.error(error);
    throw new Error('An error occurred while sending the message. Please try again.');
  }
}

function getModelNameForInferenceModel(userInferenceModel) {
  return normalizeInferenceModel(userInferenceModel || getRequiredDefaultInferenceModel());
}

function normalizeMessagesForResponses(messages) {
  if (!Array.isArray(messages)) {
    return [];
  }

  return messages.map((message) => {
    if (!message || typeof message !== 'object') {
      return message;
    }

    const normalized = message.role === 'system' ? { ...message, role: 'developer' } : { ...message };
    if (Array.isArray(message.content)) {
      normalized.content = message.content.map(part => {
        if (part.type === 'text') return { type: 'input_text', text: part.text };
        if (part.type === 'image_url') return {
          type: 'input_image', image_url: part.image_url.url,
          ...(part.image_url.detail ? { detail: part.image_url.detail } : {}),
        };
        return part;
      });
    }
    return normalized;
  });
}

function extractResponsesOutputText(response) {
  if (!response || typeof response !== 'object') {
    return '';
  }

  if (typeof response.output_text === 'string') {
    return response.output_text;
  }

  const output = response.output;
  if (!Array.isArray(output)) {
    return '';
  }

  const texts = [];
  for (const item of output) {
    if (!item || typeof item !== 'object' || item.type !== 'message') {
      continue;
    }
    const contentList = item.content;
    if (!Array.isArray(contentList)) {
      continue;
    }
    for (const content of contentList) {
      if (!content || typeof content !== 'object') {
        continue;
      }
      if (content.type === 'output_text' && typeof content.text === 'string') {
        texts.push(content.text);
      }
    }
  }

  return texts.join('');
}
