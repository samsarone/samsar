import { useUiLanguage } from '../../../../hooks/useUiLanguage.js';
import { getKlingImageAppRequestOptions } from '../../../../utils/KlingImageModel.mjs';
import { translateText as uiText } from '../../../../utils/localization.js';
import { useEffect, useMemo, useState } from "react";
import CommonButton from "../../../common/CommonButton.tsx";
import ModelAdapterSelect from "../../../common/ModelAdapterSelect.jsx";
import {
  IMAGE_GENERAITON_MODEL_TYPES,
  imageGenerationModelSupportsAspectRatio,
} from "../../../../constants/Types.ts";
import { useColorMode } from "../../../../contexts/ColorMode.jsx";
import { IMAGE_MODEL_PRICES } from "../../../../constants/ModelPrices.jsx";
import TextareaAutosize from "react-textarea-autosize";
import ImagePayloadAspectRatioSelector from "../../../image/ImagePayloadAspectRatioSelector.jsx";
import { imageAspectRatioOptions } from "../../../../constants/ImageAspectRatios.js";
import { useDeploymentModelAvailability } from "../../../../hooks/useDeploymentModelAvailability.js";
import { filterOptionsForDeploymentModelValues } from "../../../../utils/deploymentProviders.js";
import { useUser } from "../../../../contexts/UserContext.jsx";
import { mergeCustomTextToImageModelDefinitions } from "../../../../utils/customTextToImageAdapters.mjs";
import {
  filterImageModelsForDeploymentScope,
  isProviderBilledImagePricing,
} from "../../../../utils/imageModelAvailability.mjs";

import { FaCheck, FaQuestionCircle } from "react-icons/fa";
import { Tooltip } from "react-tooltip";
import "react-tooltip/dist/react-tooltip.css";

export default function OverlayPromptGenerator(props) {
  const uiLanguage = useUiLanguage();
  const {
    promptText,
    setPromptText,
    isGenerationPending,
    selectedGenerationModel,
    setSelectedGenerationModel,
    generationError,
    submitGenerateNewRequest,
    aspectRatio,
    setAspectRatio,
    canvasDimensions,
    layoutMode = "square",
    showAspectRatioSelector = false,
    editorVariant = "videoStudio",
  } = props;

  const { colorMode } = useColorMode();
  const { user } = useUser();
  const [retryOnFailure, setRetryOnFailure] = useState(false);
  const [isCharacterImage, setIsCharacterImage] = useState(false);
  const [selectedImageStyle, setSelectedImageStyle] = useState(null);
  const {
    isStandaloneDeployment: isStandaloneModelFilteringEnabled,
    imageModelValues,
    primaryAdapterByModel,
  } = useDeploymentModelAvailability();
  const availableImageModels = useMemo(
    () => {
      const scopedModels = filterImageModelsForDeploymentScope(
        IMAGE_GENERAITON_MODEL_TYPES,
        isStandaloneModelFilteringEnabled,
      );
      const deploymentModels = isStandaloneModelFilteringEnabled
        ? filterOptionsForDeploymentModelValues(scopedModels, imageModelValues, (model) => model.key)
        : scopedModels;
      const modelsWithCustomAdapters = isStandaloneModelFilteringEnabled
        ? mergeCustomTextToImageModelDefinitions(deploymentModels, user?.custom_adapters)
        : deploymentModels;
      return modelsWithCustomAdapters.filter((model) =>
        imageGenerationModelSupportsAspectRatio(model, aspectRatio)
      );
    },
    [uiLanguage, aspectRatio, imageModelValues, isStandaloneModelFilteringEnabled, user?.custom_adapters]
  );

  const isPortraitLayout = layoutMode === "portrait";
  const isImageStudioPrompt = editorVariant === "imageStudio";
  const selectShell =
    `text-fg border border-line-control ${colorMode === "dark" ? 'bg-[#151720] focus:border-[#f6c453] focus:outline-none focus:ring-2 focus:ring-[#f6c453]/20' : 'bg-slate-50 shadow-sm'}`;
  const textareaShell =
    `text-fg border border-line-control ${colorMode === "dark" ? 'bg-[#151720] focus:border-[#f6c453] focus:outline-none focus:ring-2 focus:ring-[#f6c453]/20' : 'bg-slate-50 shadow-sm'}`;
  const checkboxText =
    colorMode === "dark" ? "text-slate-200" : "text-slate-600";
  const fieldLabelClassName =
    'text-xs font-semibold text-fg-secondary';
  const controlGroupClassName = isPortraitLayout && !isImageStudioPrompt
    ? "flex w-full min-w-0 flex-col items-stretch gap-1.5"
    : isImageStudioPrompt
    ? "flex w-full min-w-0 items-center gap-4"
    : "flex w-full min-w-0 items-center gap-3";
  const topControlRowClassName = isPortraitLayout && !isImageStudioPrompt
    ? "flex w-full items-center gap-3"
    : isImageStudioPrompt
    ? "flex w-full flex-wrap items-center gap-4"
    : "flex w-full flex-wrap items-center gap-3";
  const selectControlGroupClassName = isPortraitLayout && !isImageStudioPrompt
    ? "flex shrink-0 items-center"
    : isImageStudioPrompt
    ? "flex w-full min-w-0 flex-auto items-center gap-2"
    : "flex min-w-[220px] flex-1 items-center gap-3";
  const optionRowClassName = isPortraitLayout
    ? isImageStudioPrompt
      ? "flex flex-wrap items-center gap-3"
      : "ml-auto flex flex-wrap items-center justify-end gap-2"
    : isImageStudioPrompt
    ? "flex flex-wrap items-center gap-3"
    : "ml-auto flex flex-wrap items-center gap-2";
  const optionChipBase =
    `bg-surface-muted border border-line-strong text-fg-tertiary ${colorMode === "dark" ? 'hover:bg-[#292d3a]' : 'hover:bg-white'}`;
  const optionChipActive =
    colorMode === "dark"
      ? "bg-[#f6c453]/14 border border-[#f6c453]/55 text-[#fff1c8]"
      : "bg-slate-100 border border-slate-300 text-slate-900";
  const optionIndicatorBase =
    `bg-surface-sunken text-fg-secondary ${colorMode === "dark" ? 'border-[#667188]' : 'border-slate-300'}`;
  const optionIndicatorActive =
    colorMode === "dark"
      ? "border-[#f6c453] bg-[#f6c453] text-[#101117]"
      : "border-slate-400 bg-slate-900 text-white";
  const inputPaddingClass = isImageStudioPrompt
    ? "rounded-xl px-4 py-3 text-sm"
    : isPortraitLayout
    ? "rounded-lg px-3 py-2.5 text-sm"
    : "rounded-md px-2.5 py-2";
  const labelClassName = isImageStudioPrompt
    ? colorMode === "dark"
      ? "text-sm font-semibold text-slate-100"
      : "text-sm font-semibold text-slate-800"
    : fieldLabelClassName;
  const checkboxChipClassName = isImageStudioPrompt
    ? "inline-flex cursor-pointer items-center gap-2 rounded-full px-3 py-2 text-xs font-medium transition-colors duration-150"
    : "inline-flex cursor-pointer items-center gap-2 rounded-full px-2.5 py-1.5 text-caption font-medium transition-colors duration-150";
  const promptTextareaMaxRows = isImageStudioPrompt
    ? 7
    : isPortraitLayout
    ? 4
    : 4;

  useEffect(() => {
    const storedDefaultModel = localStorage.getItem("defaultModel");
    if (
      storedDefaultModel &&
      availableImageModels.some((model) => model.key === storedDefaultModel)
    ) {
      setSelectedGenerationModel(storedDefaultModel);
      return;
    }
    if (
      selectedGenerationModel &&
      !availableImageModels.some((model) => model.key === selectedGenerationModel) &&
      availableImageModels[0]?.key
    ) {
      setSelectedGenerationModel(availableImageModels[0].key);
    }
  }, [availableImageModels, selectedGenerationModel, setSelectedGenerationModel]);

  useEffect(() => {
    if (!selectedGenerationModel) return;

    const modelDef = availableImageModels.find(
      (model) => model.key === selectedGenerationModel
    );
    if (!modelDef) {
      const fallbackModel = availableImageModels[0]?.key;
      if (fallbackModel) {
        setSelectedGenerationModel(fallbackModel);
        localStorage.setItem("defaultModel", fallbackModel);
        localStorage.setItem("defaultImageModel", fallbackModel);
      }
      return;
    }
    if (modelDef?.imageStyles?.length) {
      const localKey = `defaultImageStyle_${selectedGenerationModel}`;
      const storedStyle = localStorage.getItem(localKey);
      const isValidStyle = modelDef.imageStyles.includes(storedStyle);

      if (storedStyle && isValidStyle) {
        setSelectedImageStyle(storedStyle);
      } else {
        setSelectedImageStyle(modelDef.imageStyles[0]);
      }
    } else {
      setSelectedImageStyle(null);
    }
  }, [availableImageModels, selectedGenerationModel, setSelectedGenerationModel]);

  const modelPricing = IMAGE_MODEL_PRICES.find(
    (model) => model.key === selectedGenerationModel
  );
  const usesProviderBilling =
    isStandaloneModelFilteringEnabled && isProviderBilledImagePricing(modelPricing);
  const modelCostTooltip = usesProviderBilling
    ? uiText("Billed directly by the configured provider API")
    : uiText("Usage-based image pricing; charged when each model call completes");
  const selectedModelDefinition = availableImageModels.find(
    (model) => model.key === selectedGenerationModel
  );

  const setSelectedModelDisplay = (newModel) => {
    setSelectedGenerationModel(newModel);
    localStorage.setItem("defaultModel", newModel);
  };

  const handleImageStyleChange = (event) => {
    const newStyle = event.target.value;
    setSelectedImageStyle(newStyle);
    const localKey = `defaultImageStyle_${selectedGenerationModel}`;
    localStorage.setItem(localKey, newStyle);
  };

  const handleSubmit = () => {
    if (!availableImageModels.some((model) => model.key === selectedGenerationModel)) return;

    const payload = {
      prompt: promptText,
      model: selectedGenerationModel,
      ...getKlingImageAppRequestOptions(selectedGenerationModel),
      retryOnFailure,
      isCharacterImage,
      aspectRatio,
    };

    if (selectedModelDefinition?.imageStyles?.length && selectedImageStyle) {
      payload.imageStyle = selectedImageStyle;
    }

    submitGenerateNewRequest(payload);
  };

  const errorDisplay = generationError ? (
    <div className="shrink-0 text-center text-sm text-red-500">{generationError}</div>
  ) : null;

  return (
    <div className="flex h-full min-h-full w-full flex-col gap-2 pb-0.5">
      <div className={`shrink-0 ${topControlRowClassName}`}>
        <div className={selectControlGroupClassName}>
          <div
            className={`${labelClassName} flex shrink-0 items-center gap-1 whitespace-nowrap`}
          >
            <span>{uiText("Model")}</span>
            <a
              data-tooltip-id="modelCostTooltip"
              data-tooltip-content={modelCostTooltip}
            >
              <FaQuestionCircle className="text-caption" />
            </a>
            <Tooltip id="modelCostTooltip" place="right" effect="solid" />
          </div>
          {!isPortraitLayout ? (
            <ModelAdapterSelect
              options={availableImageModels}
              value={selectedGenerationModel}
              onChange={setSelectedModelDisplay}
              primaryAdapterByModel={primaryAdapterByModel}
              isStandaloneDeployment={isStandaloneModelFilteringEnabled}
              valueMode="value"
              hostedControl="native"
              nativeClassName={`${selectShell} min-w-0 flex-1 ${inputPaddingClass}`}
              styles={{
                container: (provided) => ({
                  ...provided,
                  width: 0,
                  flex: "1 1 0%",
                }),
              }}
            />
          ) : null}
        </div>

        {selectedModelDefinition?.imageStyles?.length ? (
          <div className={selectControlGroupClassName}>
            <div className={`${labelClassName} shrink-0 whitespace-nowrap`}>{uiText("Style")}</div>
            <select
              onChange={handleImageStyleChange}
              value={selectedImageStyle || ""}
              className={`${selectShell} min-w-0 flex-1 ${inputPaddingClass}`}
            >
              {selectedModelDefinition.imageStyles.map((style) => (
                <option key={style} value={style}>
                  {style}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        <div className={`${optionRowClassName} ${checkboxText}`}>
          <label
            className={`${checkboxChipClassName} ${
              retryOnFailure ? optionChipActive : optionChipBase
            }`}
          >
            <input
              type="checkbox"
              className="sr-only"
              checked={retryOnFailure}
              onChange={(event) => setRetryOnFailure(event.target.checked)}
            />
            <span
              className={`flex h-4 w-4 items-center justify-center rounded-[4px] border text-[9px] ${
                retryOnFailure ? optionIndicatorActive : optionIndicatorBase
              }`}
            >
              {retryOnFailure ? <FaCheck /> : null}
            </span>
            <span className="flex items-center gap-1">{uiText("Retry")}<a
                data-tooltip-id="retryOnFailTooltip"
                data-tooltip-content={uiText("Retry generation if it fails up to 3 times with prompt variants")}
              >
                <FaQuestionCircle className="text-micro opacity-70" />
              </a>
              <Tooltip id="retryOnFailTooltip" place="right" effect="solid" />
            </span>
          </label>

          <label
            className={`${checkboxChipClassName} ${
              isCharacterImage ? optionChipActive : optionChipBase
            }`}
          >
            <input
              type="checkbox"
              className="sr-only"
              checked={isCharacterImage}
              onChange={(event) => setIsCharacterImage(event.target.checked)}
            />
            <span
              className={`flex h-4 w-4 items-center justify-center rounded-[4px] border text-[9px] ${
                isCharacterImage ? optionIndicatorActive : optionIndicatorBase
              }`}
            >
              {isCharacterImage ? <FaCheck /> : null}
            </span>
            <span className="flex items-center gap-1">{uiText("Speaker scene")}<a
                data-tooltip-id="characterImageTooltip"
                data-tooltip-content={uiText("Generate an image from the POV of the main character in the prompt.")}
              >
                <FaQuestionCircle className="text-micro opacity-70" />
              </a>
              <Tooltip id="characterImageTooltip" place="right" effect="solid" />
            </span>
          </label>
        </div>
      </div>

      {showAspectRatioSelector ? (
        <div className="w-full shrink-0">
          <ImagePayloadAspectRatioSelector
            label={uiText("Generation ratio")}
            value={aspectRatio}
            onChange={setAspectRatio}
            options={imageAspectRatioOptions}
            canvasDimensions={canvasDimensions}
            compactInline
          />
        </div>
      ) : null}

      <TextareaAutosize
        data-help-target={isImageStudioPrompt ? 'image-prompt' : 'studio-image-prompt'}
        onChange={(event) => setPromptText(event.target.value)}
        placeholder={uiText("Describe your prompt to generate an image")}
        className={`${textareaShell} min-h-[5rem] w-full flex-1 resize-none overflow-y-auto ${isImageStudioPrompt ? "rounded-2xl px-4 py-3.5 text-sm leading-6" : "rounded-lg px-3 py-2"}`}
        minRows={isImageStudioPrompt ? 4 : isPortraitLayout ? 2 : 2}
        maxRows={promptTextareaMaxRows}
        value={promptText}
      />

      <div
        className={`flex shrink-0 pt-1 ${
          isPortraitLayout ? "justify-stretch" : "justify-end"
        }`}
      >
        <CommonButton
          onClick={handleSubmit}
          isPending={isGenerationPending}
          extraClasses={
            isImageStudioPrompt
              ? "min-h-[46px] min-w-[160px] text-sm"
              : isPortraitLayout
              ? "w-full"
              : "min-w-[140px]"
          }
        >{uiText("Submit")}</CommonButton>
      </div>

      {errorDisplay}
    </div>
  );
}
