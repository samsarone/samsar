import { translateText as uiText } from '../../utils/localization.js';
import { parseReasoningModelChoice } from '../../utils/inferenceModelChoices.mjs';
import { isImageModelAllowedForDeploymentScope } from '../../utils/imageModelAvailability.mjs';
import { canListVideoModel } from '../../utils/videoModelAvailability.mjs';
import { IMAGE_GENERAITON_MODEL_TYPES, VIDEO_GENERATION_MODEL_TYPES } from '../../constants/Types.ts';
import { IMAGE_MODEL_PRICES, VIDEO_MODEL_PRICES } from '../../constants/ModelPrices.jsx';

export function createModelFields(inference, deployment) {
  const standalone = deployment.isStandaloneDeployment;
  const textOptions = [...new Map((inference.inferenceModelOptions || []).filter((option) =>
    !option.value.endsWith('-xhigh')).map((option) => {
    const model = parseReasoningModelChoice(option.value)?.model || option.value;
    return [model, { ...option, value: model }];
  })).values()];
  const imageOptions = IMAGE_GENERAITON_MODEL_TYPES.filter((model) => model.isExpressModel &&
    IMAGE_MODEL_PRICES.some((entry) => entry.key === model.key && (entry.providerBilled || entry.prices?.length)) &&
    isImageModelAllowedForDeploymentScope(model, standalone) &&
    (!standalone || deployment.textToVideoImageModelValues?.includes(model.key)))
    .map((model) => ({ value: model.key, label: model.name, supportedAspectRatios: model.supportedAspectRatios }));
  const videoOptions = VIDEO_GENERATION_MODEL_TYPES.filter((model) => model.isExpressModel &&
    canListVideoModel({ model, pricingEntry: VIDEO_MODEL_PRICES.find((entry) => entry.key === model.key), isStandaloneDeployment: standalone }) &&
    (!standalone || deployment.textToVideoVideoModelValues?.includes(model.key)))
    .map((model) => ({ value: model.key, label: model.name, supportedAspectRatios: model.supportedAspectRatios }));
  return [
    { key: 'inferenceModel', label: uiText('Text model'), options: textOptions },
    { key: 'imageModel', label: uiText('Image model'), options: imageOptions },
    { key: 'videoModel', label: uiText('Video model'), options: videoOptions },
  ];
}
