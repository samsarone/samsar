import { normalizeKlingModelKey, isKlingV4Model } from '../../../utils/KlingModel.mjs';
import { useUiLanguage } from '../../../hooks/useUiLanguage.js';
import { translateText as uiText } from '../../../utils/localization.js';
import { useMemo, useState, useEffect } from "react";
import CommonButton from "../../common/CommonButton.tsx";
import ModelAdapterSelect from "../../common/ModelAdapterSelect.jsx";
import {
  VIDEO_GENERATION_MODEL_TYPES,
  PIXVERRSE_VIDEO_STYLES,
} from "../../../constants/Types.ts";
import { useColorMode } from "../../../contexts/ColorMode.jsx";
import TextareaAutosize from "react-textarea-autosize";
import {
  getModelPriceForAspect,
  getVideoGenerationModelDropdownData,
  getVideoGenerationModelMeta,
} from "../util/videoGenerationModelOptions.js";
import {
  formatVideoDurationLabel,
  getVideoModelDurationUnitsForFramesPerSecond,
} from "../../../constants/ModelPrices.jsx";
import { useDeploymentModelAvailability } from "../../../hooks/useDeploymentModelAvailability.js";
import { filterOptionsForDeploymentModelValues } from "../../../utils/deploymentProviders.js";
import { isProviderBilledVideoPricing } from "../../../utils/videoModelAvailability.mjs";

const NATIVE_AUDIO_VIDEO_MODELS = new Set([
  "VEO3.1",
  "VEO3.1FAST",
  "VEO3.1I2V",
  "VEO3.1FLIV",
  "VEO3.1I2VFAST",
  "SEEDANCE2.0I2V",
  "SEEDANCE2.5I2V",
  "SEEDANCE2.5FLASHI2V",
]);

export default function VideoPromptGenerator(props) {
  useUiLanguage();
  const {
    videoPromptText,
    setVideoPromptText,
    submitGenerateNewVideoRequest,
    aiVideoGenerationPending,
    selectedVideoGenerationModel,
    setSelectedVideoGenerationModel,
    generationError,
    aspectRatio,
    activeItemList,
    currentLayer,
    sessionDetails,
    sizeVariant = "default",
  } = props;
  const isSidebarCollapsed = sizeVariant === "sidebarCollapsed";
  const isSidebarExpanded = sizeVariant === "sidebarExpanded";
  const controlGridClass = isSidebarExpanded
    ? "grid w-full grid-cols-2 gap-3"
    : "flex w-full mb-2 flex-col";
  const controlGridFullSpanClass = isSidebarExpanded ? "col-span-2" : "w-full";
  const videoFieldClass = isSidebarExpanded ? "w-full" : "w-full";
  const videoFieldLabelClass = isSidebarExpanded
    ? "mb-1 text-sm font-semibold"
    : "w-full text-sm font-bold mt-1";
  const actionRowClass = isSidebarExpanded ? "pt-4 flex justify-end" : "text-center";
  const actionButtonClass = isSidebarExpanded
    ? "min-w-[168px] text-sm"
    : isSidebarCollapsed
    ? "w-full whitespace-normal text-center leading-tight"
    : "";




  const { colorMode } = useColorMode();
  const selectShell =
    `text-fg border ${colorMode === "dark" ? 'bg-slate-900/60 border-white/10' : 'bg-white border-slate-200 shadow-sm'}`;
  const textareaShell =
    `text-fg border ${colorMode === "dark" ? 'bg-slate-900/60 border-white/10' : 'bg-white border-slate-200 shadow-sm'}`;

  const {
    isStandaloneDeployment: isStandaloneModelFilteringEnabled,
    videoModelValues,
    primaryAdapterByModel,
  } = useDeploymentModelAvailability();
  const {
    hasImageItem,
    availableModels: locallyAvailableModels,
  } = getVideoGenerationModelDropdownData({
    activeItemList,
    currentLayer,
    sessionDetails,
    isStandaloneDeployment: isStandaloneModelFilteringEnabled,
  });
  const availableModels = useMemo(
    () => (
      isStandaloneModelFilteringEnabled
        ? filterOptionsForDeploymentModelValues(locallyAvailableModels, videoModelValues, (model) => model.key)
        : locallyAvailableModels
    ),
    [isStandaloneModelFilteringEnabled, locallyAvailableModels, videoModelValues]
  );
  const availableModelKeys = useMemo(
    () => availableModels.map((model) => model.key),
    [availableModels]
  );
  const availableModelKeysSignature = availableModelKeys.join("|");

  const hasAvailableModels = availableModelKeys.length > 0;

  const {
    modelDef: selectedModelDef,
    pricing: selectedModelPricing,
    supportsImageToVideo: isImageToVideoModel,
    supportsTextToVideo: isTextToVideoModel,
    supportsFirstLastFrameToVideo: isFirstLastFrameToVideoModel,
  } = getVideoGenerationModelMeta(selectedVideoGenerationModel);

  const requiresImageButNone =
    isImageToVideoModel && !isTextToVideoModel && !hasImageItem;
  const useImgToVidSettings = isImageToVideoModel && hasImageItem;
  const supportsNativeAudio = NATIVE_AUDIO_VIDEO_MODELS.has(
    selectedVideoGenerationModel
  );
  const selectedModelDurationUnits = useMemo(() => (
    selectedModelPricing?.units?.length > 0
      ? getVideoModelDurationUnitsForFramesPerSecond(
        selectedVideoGenerationModel,
        sessionDetails?.framesPerSecond,
      )
      : null
  ), [selectedModelPricing, selectedVideoGenerationModel, sessionDetails?.framesPerSecond]);



  // ------------------
  //  Local Storage Defaults
  // ------------------
  const [useStartFrame, setUseStartFrame] = useState(() => {
    const storedStartFrame = localStorage.getItem("defaultVideoStartFrame");
    return storedStartFrame === null ? true : storedStartFrame === "true";
  });
  const [useEndFrame, setUseEndFrame] = useState(() => {
    const storedEndFrame = localStorage.getItem("defaultVideoEndFrame");
    return storedEndFrame === null ? true : storedEndFrame === "true";
  });
  const [combineLayers] = useState(() => {
    const storedCombineLayers = localStorage.getItem("combineLayers");
    return storedCombineLayers === null ? false : storedCombineLayers === "true";
  });
  const [clipLayerToAiVideo] = useState(() => {
    const storedClipLayer = localStorage.getItem("clipLayerToAiVideo");
    return storedClipLayer === null ? false : storedClipLayer === "true";
  });

  // If the selected model is "HAILUO" or "HAIPER2.0", we can allow "Optimize Prompt"
  const [optimizePrompt, setOptimizePrompt] = useState(false);

  // Duration state
  const [selectedDuration, setSelectedDuration] = useState(null);

  /**
   * NEW: We also want to show sub-styles if the model is Pixverse.
   * If the model has `modelSubTypes` (for others like "HAIPER2.0") we show those.
  **/
  const [selectedModelSubType, setSelectedModelSubType] = useState("");
  const [generateAudio, setGenerateAudio] = useState(false);

  // ------------------
  //  useEffect for initial values
  // ------------------
  useEffect(() => {
    if (availableModelKeys.length === 0) return;

    const storedModel = normalizeKlingModelKey(localStorage.getItem("defaultVideoModel"));
    const currentModel = normalizeKlingModelKey(selectedVideoGenerationModel);
    if (currentModel !== selectedVideoGenerationModel && availableModelKeys.includes(currentModel)) {
      setSelectedVideoGenerationModel(currentModel);
      return;
    }
    const fallbackModel =
      storedModel && availableModelKeys.includes(storedModel)
        ? storedModel
        : availableModelKeys[0];

    if (
      selectedVideoGenerationModel &&
      availableModelKeys.includes(selectedVideoGenerationModel)
    ) {
      return;
    }

    if (fallbackModel && fallbackModel !== selectedVideoGenerationModel) {
      setSelectedVideoGenerationModel(fallbackModel);
    }
  }, [
    availableModelKeysSignature,
    selectedVideoGenerationModel,
    setSelectedVideoGenerationModel,
  ]);

  // ------------------
  //  Whenever `selectedVideoGenerationModel` changes
  // ------------------
  useEffect(() => {
    setGenerateAudio(false);

    // If new model is "SDVIDEO", we turn off end frame
    if (selectedVideoGenerationModel === "SDVIDEO") {
      setUseEndFrame(false);
    }

    // If new model is "HAILUO" or "HAIPER2.0", set optimizePrompt from storage
    if (
      selectedVideoGenerationModel === "HAILUO" ||
      selectedVideoGenerationModel === "HAIPER2.0"
    ) {
      const storedOptimizePrompt = localStorage.getItem("defaultOptimizePrompt");
      setOptimizePrompt(storedOptimizePrompt === "true");
    } else {
      setOptimizePrompt(false);
    }

    // Reset or set the duration (based on local storage or first unit) for the newly selected model
    if (
      selectedModelDurationUnits &&
      selectedModelDurationUnits.length > 0
    ) {
      const storedDuration = localStorage.getItem(
        "defaultDurationFor" + selectedVideoGenerationModel
      );
      const parsedStoredDuration = Number(storedDuration);
      if (
        Number.isFinite(parsedStoredDuration) &&
        selectedModelDurationUnits.includes(parsedStoredDuration)
      ) {
        setSelectedDuration(parsedStoredDuration);
      } else {
        setSelectedDuration(selectedModelDurationUnits[0]);
      }
    } else {
      setSelectedDuration(null);
    }

    /**
     * UPDATED SUB-TYPE LOGIC:
     * 1) If the selected model is PIXVERSE (e.g. "PIXVERSEI2V", "PIXVERSEI2VFAST"),
     *    we'll show the PIXVERRSE_VIDEO_STYLES array as sub-types.
     * 2) Else if `modelSubTypes` are defined, use those.
     * 3) Otherwise, reset the sub-type to "".
     */
    const newModelDef = VIDEO_GENERATION_MODEL_TYPES.find(
      (m) => m.key === selectedVideoGenerationModel
    );
    if (
      selectedVideoGenerationModel.startsWith("PIXVERSE") // e.g. PIXVERSEI2V or PIXVERSEI2VFAST
    ) {
      // Load from localStorage or default to first Pixverse style
      const localStoreSubType = localStorage.getItem(
        "defaultModelSubTypeFor_" + selectedVideoGenerationModel
      );
      if (
        localStoreSubType &&
        PIXVERRSE_VIDEO_STYLES.includes(localStoreSubType)
      ) {
        setSelectedModelSubType(localStoreSubType);
      } else {
        setSelectedModelSubType(PIXVERRSE_VIDEO_STYLES[0]);
      }
    } else if (newModelDef?.modelSubTypes?.length) {
      // Attempt localStorage or default to first subType in array
      const localStoreSubType = localStorage.getItem(
        "defaultModelSubTypeFor_" + selectedVideoGenerationModel
      );
      if (
        localStoreSubType &&
        newModelDef.modelSubTypes.includes(localStoreSubType)
      ) {
        setSelectedModelSubType(localStoreSubType);
      } else {
        setSelectedModelSubType(newModelDef.modelSubTypes[0]);
      }
    } else {
      setSelectedModelSubType("");
    }
  }, [selectedVideoGenerationModel, selectedModelPricing, selectedModelDurationUnits]);

  // ------------------
  //  Handlers
  // ------------------
  const setSelectedModelDisplay = (newModel) => {
    setSelectedVideoGenerationModel(newModel);
    localStorage.setItem("defaultVideoModel", newModel);
  };

  const handleDurationChange = (e) => {
    const duration = Number(e.target.value);
    setSelectedDuration(duration);
    localStorage.setItem(
      "defaultDurationFor" + selectedVideoGenerationModel,
      duration.toString()
    );
  };

  const handleStartFrameChange = (e) => {
    const checked = e.target.checked;
    setUseStartFrame(checked);
    localStorage.setItem("defaultVideoStartFrame", checked.toString());
  };





  const submitOptimizePromptToggle = (checked) => {
    setOptimizePrompt(checked);
    localStorage.setItem("defaultOptimizePrompt", checked.toString());
  };

  const handleGenerateAudioChange = (e) => {
    setGenerateAudio(e.target.checked);
  };

  // Save the sub-type to local storage whenever changed
  const handleModelSubTypeChange = (e) => {
    const subType = e.target.value;
    setSelectedModelSubType(subType);
    localStorage.setItem(
      "defaultModelSubTypeFor_" + selectedVideoGenerationModel,
      subType
    );
  };

  const handleSubmit = () => {
    if (!hasAvailableModels) return;
    if (requiresImageButNone) return;
    // Validate prompt text
    if (!videoPromptText || videoPromptText.trim().length === 0) {
      return;
    }

    // Build a payload to pass to your generation request
    const payload = {
      useStartFrame:
        isFirstLastFrameToVideoModel
          ? true
          : selectedVideoGenerationModel === "SDVIDEO"
          ? true
          : useImgToVidSettings
          ? useStartFrame
          : false,
      useEndFrame:
        isFirstLastFrameToVideoModel
          ? true
          : selectedVideoGenerationModel === "SDVIDEO"
          ? false
          : useImgToVidSettings
          ? useEndFrame
          : false,
      combineLayers,
      clipLayerToAiVideo,
    };

    // Add optimizePrompt to the payload if model is HAILUO or HAIPER2.0
    if (
      selectedVideoGenerationModel === "HAILUO" ||
      selectedVideoGenerationModel === "HAIPER2.0"
    ) {
      payload.usePromptOptimizer = optimizePrompt;
    }

    // Add selectedDuration if it exists
    if (selectedDuration !== null) {
      payload.duration = selectedDuration;
    }

    if (supportsNativeAudio) {
      payload.generateAudio = generateAudio === true;
    }

    // Add model sub-type if any
    if (selectedModelSubType) {
      payload.modelSubType = selectedModelSubType;
    }

    submitGenerateNewVideoRequest(payload);
  };

  // ------------------
  //  Pricing
  // ------------------
  const modelPricing = selectedModelPricing
    ? {
      ...selectedModelPricing,
      ...(selectedModelDurationUnits ? { units: selectedModelDurationUnits } : {}),
    }
    : selectedModelPricing;
  const priceObj = getModelPriceForAspect(modelPricing, aspectRatio);
  let modelPrice = priceObj ? priceObj.price : 0;
  const isProviderBilled = isProviderBilledVideoPricing(modelPricing);

  // Adjust price based on selected duration
  if (modelPricing?.isPerSecondPricing && selectedDuration !== null) {
    modelPrice *= selectedDuration;
  } else if (modelPricing?.units && selectedDuration !== null) {
    const unitIndex = modelPricing.units.findIndex(
      (unit) => unit.toString() === selectedDuration.toString()
    );
    const generationCostMultiplier = unitIndex + 1;
    modelPrice = modelPrice * generationCostMultiplier;
  }

  const errorDisplay = generationError ? (
    <div className="text-red-500 text-center text-sm">{generationError}</div>
  ) : null;


  return (
    <div>
      <div className={controlGridClass}>
        <div className={controlGridFullSpanClass}>
          <div className="text-xs font-semibold text-gray-300">
            {isProviderBilled ? (
              <span className="text-blue-300">
                {modelPricing?.key === 'HUMMINGBIRDLIPSYNC'
                  ? uiText("15 credits per requested second (unverified-price fallback)")
                  : uiText("Model-specific charge on completion")}
              </span>
            ) : (
              <>
                <span className="text-blue-300">{isKlingV4Model(selectedVideoGenerationModel)
                  ? `${Math.round(modelPrice * 10000) / 10000} ${uiText("Credits")} · 720p`
                  : uiText("Charged on completion")}</span>
              </>
            )}
          </div>
        </div>

        {/* Start / End Frame & Trim Scene Checkboxes (only if we have an image to drive img-to-vid) */}
        <div className={`${controlGridFullSpanClass} flex w-full items-center mt-2 flex-wrap`}>
          {useImgToVidSettings && !isFirstLastFrameToVideoModel && (
            <>
              {/* Start Frame Checkbox */}
              <label className="inline-flex items-center text-sm mr-4">
                <input
                  type="checkbox"
                  checked={useStartFrame}
                  onChange={handleStartFrameChange}
                  className="form-checkbox h-4 w-4 text-blue-600"
                />
                <span className="ml-2 text-xs">{uiText("Start frame")}</span>
              </label>

            </>
          )}

          {/* Optimize Prompt Checkbox for HAILUO and HAIPER2.0 */}
          {(selectedVideoGenerationModel === "HAILUO" ||
            selectedVideoGenerationModel === "HAIPER2.0") && (
            <label className="inline-flex items-center text-xs mr-4">
              <input
                type="checkbox"
                checked={optimizePrompt}
                onChange={(e) => submitOptimizePromptToggle(e.target.checked)}
                className="form-checkbox h-4 w-4 text-blue-600"
              />
              <span className="ml-2 text-xs">{uiText("Optimize Prompt")}</span>
            </label>
          )}

          {supportsNativeAudio && (
            <label className="inline-flex items-center text-xs mr-4">
              <input
                type="checkbox"
                checked={generateAudio}
                onChange={handleGenerateAudioChange}
                className="form-checkbox h-4 w-4 text-blue-600"
              />
              <span className="ml-2 text-xs">{uiText("Generate audio")}</span>
            </label>
          )}
        </div>

        {/* Model Select */}
        <div data-help-target={hasAvailableModels ? 'studio-video-model' : undefined} className={videoFieldClass}>
          <div className={videoFieldLabelClass}>{uiText("Model")}</div>
          <div className="flex w-full items-center mt-1">
          <ModelAdapterSelect
            aria-label={uiText("Video model")}
            options={availableModels}
            value={selectedVideoGenerationModel}
            onChange={setSelectedModelDisplay}
            primaryAdapterByModel={primaryAdapterByModel}
            isStandaloneDeployment={isStandaloneModelFilteringEnabled}
            valueMode="value"
            hostedControl="native"
            nativeClassName={`${selectShell} w-full rounded-md px-3 py-2 bg-transparent`}
            isDisabled={!hasAvailableModels}
          />
        </div>
        </div>

        {/* Duration Select (if pricing info) */}
        {modelPricing?.units && (
          <div className={videoFieldClass}>
            <div className={videoFieldLabelClass}>{uiText("Duration")}</div>
            <div className="flex w-full items-center mt-1">
              <select
                data-help-target="studio-video-duration"
                aria-label={uiText("Duration")}
                onChange={handleDurationChange}
                className={`${selectShell} w-full rounded-md px-3 py-2 bg-transparent`}
                value={selectedDuration || ""}
              >
                {modelPricing.units.map((unit) => (
                  <option key={unit} value={unit}>{uiText("{value0} seconds", { value0: formatVideoDurationLabel(unit) })}</option>
                ))}
              </select>
            </div>
          </div>
        )}



        {selectedVideoGenerationModel.startsWith("PIXVERSE") ? (
          <div className={videoFieldClass}>
            <div className={videoFieldLabelClass}>{uiText("Pixverse Style")}</div>
            <div className="flex w-full items-center mt-1">
              <select
                value={selectedModelSubType}
                onChange={handleModelSubTypeChange}
                className={`${selectShell} w-full rounded-md px-3 py-2 bg-transparent`}
              >
                {PIXVERRSE_VIDEO_STYLES.map((style) => (
                  <option key={style} value={style}>
                    {style}
                  </option>
                ))}
              </select>
            </div>
          </div>
        ) : selectedModelDef?.modelSubTypes?.length > 0 ? (
          <div className={videoFieldClass}>
            <div className={videoFieldLabelClass}>{uiText("Scene Type")}</div>
            <div className="flex w-full items-center mt-1">
              <select
                value={selectedModelSubType}
                onChange={handleModelSubTypeChange}
                className={`${selectShell} w-full rounded-md px-3 py-2 bg-transparent`}
              >
                {selectedModelDef.modelSubTypes.map((subType) => (
                  <option key={subType} value={subType}>
                    {subType}
                  </option>
                ))}
              </select>
            </div>
          </div>
        ) : null}
      </div>

      {/* Textarea (Hidden for SDVIDEO) */}
      {selectedVideoGenerationModel !== "SDVIDEO" && (
        <TextareaAutosize
          onChange={(evt) => setVideoPromptText(evt.target.value)}
          placeholder={uiText("Add prompt text here")}
          className={`${textareaShell} w-full m-auto rounded-xl px-3 py-3 bg-transparent`}
          minRows={3}
          value={videoPromptText}
        />
      )}

      {requiresImageButNone && (
        <div className="mt-1 mb-1 text-center text-xs text-blue-400">{uiText("Please generate an image first to use this model.")}</div>
      )}

      <div className={actionRowClass}>

        <CommonButton
          onClick={handleSubmit}
          isPending={aiVideoGenerationPending}
          isDisabled={requiresImageButNone || !hasAvailableModels}
          extraClasses={actionButtonClass}
        >{uiText("Submit")}</CommonButton>
      </div>

      {errorDisplay}
    </div>
  );
}
