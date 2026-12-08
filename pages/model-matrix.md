# Model matrix

Start with [hosted Samsar Studio](https://app.samsar.one) or [samsar-js](https://www.npmjs.com/package/samsar-js). The tables compare setup keys with workflow allowlists, service routes and client-only entries.

**Read across a row:** choose the Samsar request key, open its API reference, then expand into a supported deployment adapter. Samsar.js appears first for media; native inference adapters may lead the inference rows. This is documentation order, not an override of your saved runtime priority.

**Availability is scoped.** “Samsar” means a managed route is documented or registered, not a live health check. “Deployment only” requires a local adapter. The expandable lists identify older processor keys and client-only entries. Express and branching are separate allowlists, and their runtime responses can narrow the lists further.

[Hosted API overview](https://docs.samsar.one/) · [Pricing](https://docs.samsar.one/pricing) · [Provider setup and routing](providers-and-models.md) · [Setup wizard](setup-wizard.md)

## Choose a modality

- [Inference & vision](#inference) — Plan scenes, understand images, write copy and build assistants.
- [Image generation](#image) — Create scene images, illustrations and reusable visual assets.
- [Image editing](#image-edit) — Edit reference images, remove objects and fill selected regions.
- [Video generation](#video) — Generate motion from text, an image or first and last frames.
- [Speech](#speech) — Turn dialogue into narration and voice tracks.
- [Music](#music) — Generate a backing track for your video or an audio asset.
- [Lip sync](#lip-sync) — Match a visible speaker to a supplied audio track.
- [Sound effects](#sound) — Add sound to an existing video or generate an audio effect.
- [Embeddings & search](#embeddings) — Index content for semantic search and recommendations.
- [Moderation](#moderation) — Classify content with the external moderation API.
- [Transcription](#transcription) — Align speech with text for transcripts and subtitles.

<a id="inference"></a>

## Inference & vision

Plan scenes, understand images, write copy and build assistants.

**Request field:** inference_model (workflow) / model (chat). [Samsar API reference](https://docs.samsar.one/external-requests#chat).

| Model / request key | Access | Supported adapters | Workflow scope | Notes |
| --- | --- | --- | --- | --- |
| GPT 6.2 Astra · `gpt-6.2-astra` | [Samsar.js](https://docs.samsar.one/external-requests#chat) | [OpenAI](https://platform.openai.com/docs/overview) · [Samsar.js](https://docs.samsar.one/external-requests) · [GMICloud via GenBlaze](https://docs.gmicloud.ai/) · [OpenRouter](https://openrouter.ai/docs/quickstart) | Express · Branching | Default GPT model. Supports high and xhigh effort. Legacy gpt-6-astra and gpt-5.6-sol choices normalize to Astra 6.2; GPT 6.1 Sol is a separate choice. GenBlaze requires an exact validated mapping. |
| GPT 6.1 Sol · `gpt-6.1-sol` | [Samsar.js](https://docs.samsar.one/external-requests#chat) | [OpenAI](https://platform.openai.com/docs/overview) · [Samsar.js](https://docs.samsar.one/external-requests) · [OpenRouter](https://openrouter.ai/docs/quickstart) | Express · Branching | Supports text inference and vision with high or xhigh effort. Native OpenAI, OpenRouter, and Samsar adapters. |
| Claude Opus 5.5 · `claude-opus-5.5` | [Samsar.js](https://docs.samsar.one/external-requests#chat) | [Anthropic](https://platform.claude.com/docs/en/api/overview) · [Samsar.js](https://docs.samsar.one/external-requests) · [OpenRouter](https://openrouter.ai/docs/quickstart) | Express · Branching | Supports text inference and vision with high or xhigh effort. Native Anthropic, OpenRouter, and Samsar adapters. |
| Claude Fable 5.2 · `claude-fable-5.2` | [Samsar.js](https://docs.samsar.one/external-requests#chat) | [Anthropic](https://platform.claude.com/docs/en/api/overview) · [Samsar.js](https://docs.samsar.one/external-requests) · [OpenRouter](https://openrouter.ai/docs/quickstart) | Express · Branching | Supports text inference and vision with high or xhigh effort. Native Anthropic uses claude-fable-5-2; OpenRouter uses anthropic/claude-fable-5.2. |
| Gemini 4 Carbon High · `gemini-4-carbon` | [Samsar.js](https://docs.samsar.one/external-requests#chat) | [Google Cloud](https://cloud.google.com/vertex-ai/generative-ai/docs) · [Samsar.js](https://docs.samsar.one/external-requests) · [GMICloud via GenBlaze](https://docs.gmicloud.ai/) · [OpenRouter](https://openrouter.ai/docs/quickstart) | Express | Text and vision use High thinking. Saved Argon selections resolve to Carbon. |
| Kimi K3 · `kimi-k3` (setup: `KIMIK3`) | [Samsar.js](https://docs.samsar.one/external-requests#chat) | [Kimi](https://platform.kimi.ai/docs/overview) · [Samsar.js](https://docs.samsar.one/external-requests) | Express | Setup key KIMIK3; inference requests use kimi-k3. Native Kimi first, then Samsar; OpenRouter is not in this chain. |
| Qwen 3.8 Max · `QWEN3.8` | [Samsar.js](https://docs.samsar.one/external-requests#chat) | [Alibaba Cloud](https://www.alibabacloud.com/help/en/model-studio/) · [Samsar.js](https://docs.samsar.one/external-requests) · [GMICloud via GenBlaze](https://docs.gmicloud.ai/) · [OpenRouter](https://openrouter.ai/docs/quickstart) | Express | Native Alibaba is a Docker option. Hosted Qwen uses OpenRouter internally; callers still use Samsar.js. |
| Gemini 4 Neon High · `gemini-4-neon` | [Samsar.js](https://docs.samsar.one/external-requests#chat) | [Google Cloud](https://cloud.google.com/vertex-ai/generative-ai/docs) · [Samsar.js](https://docs.samsar.one/external-requests) · [GMICloud via GenBlaze](https://docs.gmicloud.ai/) · [OpenRouter](https://openrouter.ai/docs/quickstart) | Express | Text and vision use High thinking. The processor discovers Neon from configured providers independently of the wizard’s Carbon entry. GenBlaze requires an exact Neon mapping. |
| GPT 6.2 Astra · extra high reasoning · `gpt-6.2-astra-xhigh` | [Samsar.js](https://docs.samsar.one/external-requests#chat) | [OpenAI](https://platform.openai.com/docs/overview) · [Samsar.js](https://docs.samsar.one/external-requests) · [OpenRouter](https://openrouter.ai/docs/quickstart) | Express · Branching | Reasoning option on GPT 6.2 Astra; providers receive the base model with xhigh effort. Omitted from the normal runtime catalog. |
| GPT 6.1 Sol · extra high reasoning · `gpt-6.1-sol-xhigh` | [Samsar.js](https://docs.samsar.one/external-requests#chat) | [OpenAI](https://platform.openai.com/docs/overview) · [Samsar.js](https://docs.samsar.one/external-requests) · [OpenRouter](https://openrouter.ai/docs/quickstart) | Express · Branching | Reasoning option on GPT 6.1 Sol; providers receive the base model with xhigh effort. Omitted from the normal runtime catalog. |
| Claude Fable 5.2 · extra high reasoning · `claude-fable-5.2-xhigh` | [Samsar.js](https://docs.samsar.one/external-requests#chat) | [Anthropic](https://platform.claude.com/docs/en/api/overview) · [Samsar.js](https://docs.samsar.one/external-requests) · [OpenRouter](https://openrouter.ai/docs/quickstart) | Express · Branching | Reasoning option on Claude Fable 5.2; providers receive the base model with xhigh effort. Omitted from the normal runtime catalog. |
| Claude Opus 5.5 · extra high reasoning · `claude-opus-5.5-xhigh` | [Samsar.js](https://docs.samsar.one/external-requests#chat) | [Anthropic](https://platform.claude.com/docs/en/api/overview) · [Samsar.js](https://docs.samsar.one/external-requests) · [OpenRouter](https://openrouter.ai/docs/quickstart) | Express · Branching | Reasoning option on Claude Opus 5.5; providers receive the base model with xhigh effort. Omitted from the normal runtime catalog. |

<a id="image"></a>

## Image generation

Create scene images, illustrations and reusable visual assets.

**Request field:** image_model (workflow) / model (image). [Samsar API reference](https://docs.samsar.one/image-api#post-imagetext_to_image).

| Model / request key | Access | Supported adapters | Workflow scope | Notes |
| --- | --- | --- | --- | --- |
| Qwen Image 3.0 Pro · `QWENIMAGE3PRO` | [Conditional API route](https://docs.samsar.one/image-api#post-imagetext_to_image) | [Alibaba Cloud](https://www.alibabacloud.com/help/en/model-studio/) | Express | Standalone and explicitly routed hosted deployments accept this key with eligible native Alibaba pay-as-you-go credentials. The worker submits one 1K-class output per call. |
| GPTImage 2.6 · `GPTIMAGE2.6` (setup: `GPTIMAGE2.5`) | [Samsar.js](https://docs.samsar.one/image-api#post-imagetext_to_image) | [Samsar.js](https://docs.samsar.one/external-requests) · [OpenAI](https://platform.openai.com/docs/overview) · [fal](https://fal.ai/docs/documentation) | Express · Branching | Submit GPTIMAGE2.6 for GPT Image 2.6 Sunburst (High). Discovery uses GPTIMAGE2.5 and older Studio selections using GPTIMAGE1 resolve to the same model. OpenAI supports hosted per-call billing. Direct Fal generation requires a standalone provider key or a prepaid workflow. |
| Seedream 5.5 · `SEEDREAM` | [Samsar.js](https://docs.samsar.one/image-api#post-imagetext_to_image) | [Samsar.js](https://docs.samsar.one/external-requests) · [fal](https://fal.ai/docs/documentation) | Express | Stable key maps to Seedream 5.5 through fal or Samsar. GMICloud 5.0 mappings are excluded for new requests; accepted historical jobs retain their submitted route. |
| Kling Image 4 · `KLINGIMAGE4` | [Samsar.js](https://docs.samsar.one/image-api#post-imagetext_to_image) | [Samsar.js](https://docs.samsar.one/external-requests) · [fal](https://fal.ai/docs/documentation) | Express · Branching | Text-to-image through fal or Samsar. App workflows support one 720p image in 16:9 or 9:16; direct image requests support native 2K, 4K and 8K output. No image-edit route. |
| NanoBanana 2 · `NANOBANANA2` | [Samsar.js](https://docs.samsar.one/image-api#post-imagetext_to_image) | [Samsar.js](https://docs.samsar.one/external-requests) · [Google Cloud](https://cloud.google.com/vertex-ai/generative-ai/docs) · [GMICloud via GenBlaze](https://docs.gmicloud.ai/) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Default model on the public text-to-image endpoint. GMICloud routing requires a validated standalone mapping. |
| NanoBanana Pro · `NANOBANANAPRO` | [Samsar.js](https://docs.samsar.one/image-api#post-imagetext_to_image) | [Samsar.js](https://docs.samsar.one/external-requests) · [Google Cloud](https://cloud.google.com/vertex-ai/generative-ai/docs) · [GMICloud via GenBlaze](https://docs.gmicloud.ai/) · [fal](https://fal.ai/docs/documentation) | Express · Branching | The public text-to-image endpoint and eligible video workflows accept this key. Fal routes the Pro key to Nano Banana 2. GMICloud routing requires a validated standalone mapping. |
| Wan2.7 Pro · `WAN2.7PRO` | [Samsar.js](https://docs.samsar.one/image-api#post-imagetext_to_image) | [Samsar.js](https://docs.samsar.one/external-requests) · [Alibaba Cloud](https://www.alibabacloud.com/help/en/model-studio/) · [fal](https://fal.ai/docs/documentation) | Express | Enable a supported adapter and check the target deployment before selecting this model. |
| F-Lite · `FLITE` | Standalone with Fal | [fal](https://fal.ai/docs/documentation) | Operation-specific | Submit through a standalone Studio session using a Fal key. Hosted Fal billing requires a verified tariff for the submitted configuration. |
| Imagen 3 · `IMAGEN3` | Studio session | [Google Cloud](https://cloud.google.com/vertex-ai/generative-ai/docs) | Operation-specific | The authenticated Studio generation endpoint accepts this key for an existing layer. The public text-to-image endpoint has a separate model allowlist. |
| FLUX 1.1 Pro · `FLUX1.1PRO` | Studio session | [fal](https://fal.ai/docs/documentation) | Operation-specific | The authenticated Studio generation endpoint accepts this key for an existing layer. The public text-to-image endpoint has a separate model allowlist. |
| DALL·E 3 · `DALLE3` | Studio session | [OpenAI](https://platform.openai.com/docs/overview) | Operation-specific | The authenticated Studio generation endpoint accepts this key for an existing layer. The public text-to-image endpoint has a separate model allowlist. |
| FLUX.1 Pro · `FLUX1PRO` | Studio session | [fal](https://fal.ai/docs/documentation) | Operation-specific | The authenticated Studio generation endpoint accepts this key for an existing layer. The public text-to-image endpoint has a separate model allowlist. |
| FLUX 1.1 Ultra · `FLUX1.1ULTRA` | Studio session | [fal](https://fal.ai/docs/documentation) | Operation-specific | The authenticated Studio generation endpoint accepts this key for an existing layer. The public text-to-image endpoint has a separate model allowlist. |
| FLUX.1 Dev · `FLUX1DEV` | Studio session | [fal](https://fal.ai/docs/documentation) | Operation-specific | The authenticated Studio generation endpoint accepts this key for an existing layer. The public text-to-image endpoint has a separate model allowlist. |
| Recraft V3 · `RECRAFTV3` | Studio session | [fal](https://fal.ai/docs/documentation) | Operation-specific | The authenticated Studio generation endpoint accepts this key for an existing layer. The public text-to-image endpoint has a separate model allowlist. |
| Stable Diffusion 3.5 · `SDV3.5` | Standalone with Fal | [fal](https://fal.ai/docs/documentation) | Operation-specific | Submit through a standalone Studio session using a Fal key. Hosted Fal billing requires a verified tariff for the submitted configuration. |
| Sana 4.8B · `SANA4.5B` | Standalone with Fal | [fal](https://fal.ai/docs/documentation) | Operation-specific | Submit through a standalone Studio session using a Fal key. Hosted Fal billing requires a verified tariff for the submitted configuration. |
| Sana Sprint · `SANASPRINT` | Standalone with Fal | [fal](https://fal.ai/docs/documentation) | Operation-specific | Submit through a standalone Studio session using a Fal key. Hosted Fal billing requires a verified tariff for the submitted configuration. |
| Recraft 20B · `RECRAFT20B` | Studio session | [fal](https://fal.ai/docs/documentation) | Operation-specific | The authenticated Studio generation endpoint accepts this key for an existing layer. The public text-to-image endpoint has a separate model allowlist. |
| Luma Photon · `PHOTON` | Standalone with Fal | [fal](https://fal.ai/docs/documentation) | Operation-specific | Submit through a standalone Studio session using a Fal key. Hosted Fal billing requires a verified tariff for the submitted configuration. |
| Luma Photon Flash · `PHOTONFLASH` | Standalone with Fal | [fal](https://fal.ai/docs/documentation) | Operation-specific | Submit through a standalone Studio session using a Fal key. Hosted Fal billing requires a verified tariff for the submitted configuration. |
| Lumina Image v2 · `LUMINAV2` | Standalone with Fal | [fal](https://fal.ai/docs/documentation) | Operation-specific | Submit through a standalone Studio session using a Fal key. Hosted Fal billing requires a verified tariff for the submitted configuration. |
| Ideogram V3 · `IDEOGRAMV3` | Studio session | [fal](https://fal.ai/docs/documentation) | Operation-specific | The authenticated Studio generation endpoint accepts this key for an existing layer. The public text-to-image endpoint has a separate model allowlist. |
| HiDream I1 · `HIDREAMI1` | Standalone with Fal | [fal](https://fal.ai/docs/documentation) | Operation-specific | Submit through a standalone Studio session using a Fal key. Hosted Fal billing requires a verified tariff for the submitted configuration. |
| Custom image endpoint · `CUSTOM_TEXT_TO_IMAGE:<adapter-id>` | Deployment only | [Custom endpoint](https://github.com/samsarone/samsar/blob/main/utils/vast-flux2/README.md) | Custom endpoint | Register a named standalone image adapter; use the exact returned key. The standalone Express image validator also accepts this key. Includes the optional Vast.ai FLUX.2 utility. |
| Imagen 3 Fast · `IMAGEN3FLASH` | Studio session | [Google Cloud](https://cloud.google.com/vertex-ai/generative-ai/docs) | Operation-specific | The authenticated Studio generation endpoint accepts this key for an existing layer. The public text-to-image endpoint has a separate model allowlist. |
| Sana · `SANA` | Standalone with Fal | [fal](https://fal.ai/docs/documentation) | Operation-specific | Submit through a standalone Studio session using a Fal key. Hosted Fal billing requires a verified tariff for the submitted configuration. |
| Reve key (Lumina Image v2 endpoint) · `REVE` | Standalone with Fal | [fal](https://fal.ai/docs/documentation) | Operation-specific | The worker sends this key to Fal’s Lumina Image v2 endpoint. Submit through a standalone Studio session using a Fal key. Hosted Fal billing requires a verified tariff for the submitted configuration. |
| Hunyuan Image · `HUNYUAN` | Standalone with Fal | [fal](https://fal.ai/docs/documentation) | Operation-specific | Submit through a standalone Studio session using a Fal key. Hosted Fal billing requires a verified tariff for the submitted configuration. |
| Imagen 4 · `IMAGEN4` | Standalone with Fal | [fal](https://fal.ai/docs/documentation) | Operation-specific | Submit through a standalone Studio session using a Fal key. Hosted Fal billing requires a verified tariff for the submitted configuration. |
| Gemma 3 image generation · `GEMMA3` | Unavailable | No adapter listed | Operation-specific | The image worker has an incomplete submission handler for this key. |

<a id="image-edit"></a>

## Image editing

Edit reference images, remove objects and fill selected regions.

**Request field:** Route-specific edit model. [Samsar API reference](https://docs.samsar.one/v2#v2-image-edit-routes).

| Model / request key | Access | Supported adapters | Workflow scope | Notes |
| --- | --- | --- | --- | --- |
| GPTImage 2.6 Edit · `GPTIMAGE2.6EDIT` (setup: `GPTIMAGE2.5EDIT`) | Studio session | [OpenAI](https://platform.openai.com/docs/overview) | Operation-specific | GPTIMAGE2.6EDIT and GPTIMAGE2.5EDIT both select GPT Image 2.6 Sunburst (High). Older Studio selections using GPTIMAGE1EDIT resolve to the same model. The authenticated Studio session accepts this edit key. The public enhancement, branding and image-set endpoints select Nano Banana 2 Edit. |
| NanoBanana 2 Edit · `NANOBANANA2EDIT` | [Hosted edit utilities](https://docs.samsar.one/image-api#post-imageenhance) | [Samsar.js](https://docs.samsar.one/external-requests) · [Google Cloud](https://cloud.google.com/vertex-ai/generative-ai/docs) · [GMICloud via GenBlaze](https://docs.gmicloud.ai/) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Enhance, remove branding and add image set all select this model. The Studio picker also exposes it for prompt edits. GMICloud supports individual edits in standalone installations. |
| NanoBanana Pro Edit · `NANOBANANAPROEDIT` | Studio session | [Google Cloud](https://cloud.google.com/vertex-ai/generative-ai/docs) · [GMICloud via GenBlaze](https://docs.gmicloud.ai/) · [fal](https://fal.ai/docs/documentation) | Operation-specific | The authenticated Studio session accepts this edit key. The public enhancement, branding and image-set endpoints select Nano Banana 2 Edit. |
| Bria Eraser · `BRIA_ERASER` | Studio session | [GMICloud via GenBlaze](https://docs.gmicloud.ai/) · [fal](https://fal.ai/docs/documentation) | Operation-specific | The authenticated Studio session accepts this edit key. The public enhancement, branding and image-set endpoints select Nano Banana 2 Edit. |
| Bria GenFill · `BRIA_GENFILL` | Studio session | [GMICloud via GenBlaze](https://docs.gmicloud.ai/) · [fal](https://fal.ai/docs/documentation) | Operation-specific | The authenticated Studio session accepts this edit key. The public enhancement, branding and image-set endpoints select Nano Banana 2 Edit. |
| FLUX.1 Pro Fill · `FLUX1PROFILL` | Standalone with Fal | [fal](https://fal.ai/docs/documentation) | Operation-specific | Submit through a standalone Studio session using a Fal key. Hosted Fal billing requires a verified tariff for the submitted configuration. |
| FLUX 1.1 Pro Ultra Redux · `FLUX1.1PROULTRAREDUX` | Standalone with Fal | [fal](https://fal.ai/docs/documentation) | Operation-specific | Submit through a standalone Studio session using a Fal key. Hosted Fal billing requires a verified tariff for the submitted configuration. |
| FLUX 1.1 Pro Redux · `FLUX1.1PROREDUX` | Studio session | [fal](https://fal.ai/docs/documentation) | Operation-specific | The authenticated Studio session accepts this edit key. The public enhancement, branding and image-set endpoints select Nano Banana 2 Edit. |
| Bria Background Removal · `BRIA_BACKGROUNDREMOVE` | Studio session | [fal](https://fal.ai/docs/documentation) | Operation-specific | The authenticated Studio session accepts this edit key. The public enhancement, branding and image-set endpoints select Nano Banana 2 Edit. |
| Nano Banana Edit (legacy key) · `NANOBANANAEDIT` | Studio session | [Google Cloud](https://cloud.google.com/vertex-ai/generative-ai/docs) · [fal](https://fal.ai/docs/documentation) | Operation-specific | The Studio image worker accepts this legacy Nano Banana 2 Edit key. Use NANOBANANA2EDIT for current sessions. |

<a id="video"></a>

## Video generation

Generate motion from text, an image or first and last frames.

**Request field:** video_model. [Samsar API reference](https://docs.samsar.one/external-requests#video).

| Model / request key | Access | Supported adapters | Workflow scope | Notes |
| --- | --- | --- | --- | --- |
| Runway Gen-4 · `RUNWAYML` | [Samsar.js](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [Runway](https://docs.dev.runwayml.com/) | Operation-specific | Express turns planned scene images into motion. This is different from a raw text-to-video model call. |
| Veo3.1 · `VEO3.1` | [Samsar.js](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [Google Cloud](https://cloud.google.com/vertex-ai/generative-ai/docs) · [GMICloud via GenBlaze](https://docs.gmicloud.ai/) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Text-to-video model; the I2V variants have separate keys. |
| Veo3.1 Fast · `VEO3.1FAST` | [Samsar.js](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [Google Cloud](https://cloud.google.com/vertex-ai/generative-ai/docs) · [GMICloud via GenBlaze](https://docs.gmicloud.ai/) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Fast text-to-video model; use VEO3.1I2VFAST for Express scene animation. |
| VEO3.1 Img2Vid · `VEO3.1I2V` | [Samsar.js](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [Google Cloud](https://cloud.google.com/vertex-ai/generative-ai/docs) · [GMICloud via GenBlaze](https://docs.gmicloud.ai/) · [fal](https://fal.ai/docs/documentation) | Express · Branching | Enable a supported adapter and check the target deployment before selecting this model. |
| VEO3.1 Fast Img2Vid · `VEO3.1I2VFAST` | [Samsar.js](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [Google Cloud](https://cloud.google.com/vertex-ai/generative-ai/docs) · [GMICloud via GenBlaze](https://docs.gmicloud.ai/) · [fal](https://fal.ai/docs/documentation) | Express · Branching | Enable a supported adapter and check the target deployment before selecting this model. |
| VEO3.1 Frame to Video · `VEO3.1FLIV` | Studio session | [Samsar.js](https://docs.samsar.one/external-requests) · [GMICloud via GenBlaze](https://docs.gmicloud.ai/) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Studio requires two adjacent image layers with a start frame in each. The single-image direct API creates only one layer. |
| Nvidia Cosmos 3 · `COSMOS3SUPERI2V` | [Samsar.js](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Enable a supported adapter and check the target deployment before selecting this model. |
| Seedance 1.5 I2V · `SEEDANCEI2V` | [Samsar.js](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [GMICloud via GenBlaze](https://docs.gmicloud.ai/) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Enable a supported adapter and check the target deployment before selecting this model. |
| Seedance 2.0 I2V · `SEEDANCE2.0I2V` | [Samsar.js](https://docs.samsar.one/external-requests#video) | [GMICloud via GenBlaze](https://docs.gmicloud.ai/) · [fal](https://fal.ai/docs/documentation) | Express · Branching | Hosted generation requires the enabled GMICloud route seedance-2-0-260128. In Docker the wizard offers fal or a validated GenBlaze route. |
| Seedance 2.5 I2V · `SEEDANCE2.5I2V` | [Samsar.js](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [GMICloud via GenBlaze](https://docs.gmicloud.ai/) · [fal](https://fal.ai/docs/documentation) | Express | The agent plans 5, 10 or 15 second scenes. Direct standard 2.5 clips also support 20 seconds at 720p. Exact GenBlaze route: seedance-2-5-260628. Hosted worker uses GMICloud internally. |
| Seedance 2.5 Flash I2V · `SEEDANCE2.5FLASHI2V` | [Samsar.js](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [fal](https://fal.ai/docs/documentation) | Express | Seedance 2.5 Flash through fal or Samsar. Native audio, optional end frame, 480p or 720p, and 4–30 second clips. Hosted workflows retain standard 2.5 family rates. GMICloud Flash is not advertised without a verified model. |
| Kling 4 I2V (legacy 3 Pro key) · `KLINGIMGTOVID3PRO` | [Samsar.js](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Legacy setup/request alias: new requests normalize to KLINGIMGTOVID4. Previously submitted jobs retain their saved endpoint. New submissions use the Kling 4 adapter chain. |
| Kling 4 I2V (legacy Turbo key) · `KLINGIMGTOVIDTURBO` | [Samsar.js](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Legacy setup/request alias: new requests normalize to KLINGIMGTOVID4. Previously submitted jobs retain their saved endpoint. New submissions use the Kling 4 adapter chain. |
| Kling 1.6 Pro · `KLINGIMGTOVIDPRO` | [Samsar.js](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [GMICloud via GenBlaze](https://docs.gmicloud.ai/) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Enable a supported adapter and check the target deployment before selecting this model. |
| Kling 2.1 Master · `KLINGIMGTOVID2.1MASTER` | [Samsar.js](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [GMICloud via GenBlaze](https://docs.gmicloud.ai/) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Enable a supported adapter and check the target deployment before selecting this model. |
| Kling 2.1 Pro · `KLINGIMGTOVID2.1PRO` | [Samsar.js](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [GMICloud via GenBlaze](https://docs.gmicloud.ai/) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Enable a supported adapter and check the target deployment before selecting this model. |
| Kling 2.1 Standard · `KLINGIMGTOVID2.1STANDARD` | [Samsar.js](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [GMICloud via GenBlaze](https://docs.gmicloud.ai/) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Enable a supported adapter and check the target deployment before selecting this model. |
| Hailuo 02 Pro · `HAILUOPRO` | [Samsar.js](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [GMICloud via GenBlaze](https://docs.gmicloud.ai/) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Direct text-only clips require an adapter that accepts an omitted start image, such as the validated GenBlaze route. The fal worker submits to an image-to-video endpoint. |
| HappyWan I2V · `HAPPYWANI2V` | Deployment only | [Alibaba Cloud](https://www.alibabacloud.com/help/en/model-studio/) · [fal](https://fal.ai/docs/documentation) | Express · Branching | Enable a supported adapter and check the target deployment before selecting this model. |
| Happy Horse 1.1 I2V · `HAPPYHORSEI2V` | [Samsar.js](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [Alibaba Cloud](https://www.alibabacloud.com/help/en/model-studio/) · [GMICloud via GenBlaze](https://docs.gmicloud.ai/) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Stable key currently maps to Happy Horse 1.1 I2V. |
| Kling 4 Img2Vid · `KLINGIMGTOVID4` | [Samsar.js](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [fal](https://fal.ai/docs/documentation) | Express | Kling 4 I2V: 720p, no native audio, 5, 10, 15, 20, 25, 30 second clips. Check the target deployment for adapter availability. |
| Kling 4 Text2Vid · `KLINGTXTTOVID4` | [Samsar.js](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Kling 4 T2V: 720p, no native audio, 5, 10, 15, 20, 25, 30 second clips. Direct clip generation; not an Express scene-motion selection. |
| Stable Video · `SDVIDEO` | [Direct image-to-video](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Send a public starting image through direct_image_to_video. Uses the starting image. Outside the standard Express allowlist and current Studio picker. |
| Haiper 2.0 I2V · `HAIPER2.0` | Tariff unavailable | [fal](https://fal.ai/docs/documentation) | Operation-specific | The fal worker has submission and polling handlers. Metered direct requests are rejected before the provider call because this model has no configured tariff. |
| SkyReels I2V · `SKYREELSI2V` | [Direct image-to-video](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Send a public starting image through direct_image_to_video. Uses the starting image and prompt. Outside the standard Express allowlist and current Studio picker. |
| Veo 2 text-to-video · `VEO` | Worker only | [fal](https://fal.ai/docs/documentation) | Operation-specific | The worker has a priced fal text-only endpoint. The direct text-to-video API excludes this key. Use VEOI2V to animate a starting image. |
| Veo 2 I2V · `VEOI2V` | [Direct image-to-video](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Send a public starting image through direct_image_to_video. Use VEOI2V for the image-conditioned Veo 2 worker. Outside the standard Express allowlist and current Studio picker. |
| PixVerse 4.5 I2V · `PIXVERSEI2V` | [Direct image-to-video](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Send a public starting image through direct_image_to_video. Metered submissions accept 720p at 5 or 8 seconds. Outside the standard Express allowlist and current Studio picker. |
| PixVerse 4.5 Fast I2V · `PIXVERSEI2VFAST` | [Direct image-to-video](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Send a public starting image through direct_image_to_video. Metered submissions accept 720p at 5 or 8 seconds. Outside the standard Express allowlist and current Studio picker. |
| Pika 2.2 I2V · `PIKA2.2I2V` | [Direct image-to-video](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Send a public starting image through direct_image_to_video. Metered submissions accept the 5-second 720p configuration. Outside the standard Express allowlist and current Studio picker. |
| Magi Distilled I2V · `MAGIDISTILLED` | [Direct image-to-video](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Send a public starting image through direct_image_to_video. The metered configuration uses the provider defaults of 96 frames, 720p and 16 steps. Outside the standard Express allowlist and current Studio picker. |
| Vidu I2V · `VIDUI2V` | [Direct image-to-video](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Send a public starting image through direct_image_to_video. Uses the starting image and prompt. Outside the standard Express allowlist and current Studio picker. |
| Wan 2.2 A14B I2V · `WANI2V` | [Direct image-to-video](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Send a public starting image through direct_image_to_video. Uses 81 frames by default or 121 for a requested duration of 7 seconds. The tariff uses 16 frames per second. Outside the standard Express allowlist and current Studio picker. |
| Wan 2.2 5B I2V · `WANI2V5B` | [Direct image-to-video](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Send a public starting image through direct_image_to_video. Metered requests support 81 frames. A requested duration of 7 seconds selects 121 frames and fails tariff validation. Outside the standard Express allowlist and current Studio picker. |
| Kling 1.6 Standard I2V · `KLINGIMGTOVIDSTANDARD` | [Direct image-to-video](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Send a public starting image through direct_image_to_video. Routes to fal’s v1.6 standard image-to-video endpoint. Outside the standard Express allowlist and current Studio picker. |
| Kling 2 Master I2V · `KLINGIMGTOVIDPROMASTER` | [Direct image-to-video](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Send a public starting image through direct_image_to_video. Routes to fal’s v2 master image-to-video endpoint. Outside the standard Express allowlist and current Studio picker. |
| Kling 1.6 Standard text-to-video · `KLINGTXTTOVIDSTANDARD` | Worker only | [fal](https://fal.ai/docs/documentation) | Operation-specific | The worker retains a priced fal text-only endpoint. The direct text-to-video allowlist excludes this key. |
| Kling 1.6 Pro text-to-video · `KLINGTXTTOVIDPRO` | Worker only | [fal](https://fal.ai/docs/documentation) | Operation-specific | The worker retains a priced fal text-only endpoint. The direct text-to-video allowlist excludes this key. |
| Kling (unspecified version) · `KLING` | No mapped endpoint | No adapter listed | Operation-specific | The generic worker key has no matching Kling endpoint or metered tariff. Use a versioned key. |
| Luma · `LUMA` | No active worker | No adapter listed | Operation-specific | The legacy queue key has no active native submission or polling handler. |
| Luma Flash 2 · `LUMAFLASH2` | No active worker | No adapter listed | Operation-specific | The legacy queue key has no active native submission or polling handler. |
| Kling 4 T2V (legacy Turbo key) · `KLINGTXTTOVIDTURBO` | [Direct text-to-video](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [fal](https://fal.ai/docs/documentation) | Operation-specific | New text-to-video requests normalize this key to KLINGTXTTOVID4. |
| Kling 4 T2V (legacy 3 Pro key) · `KLINGTXTTOVID3PRO` | [Direct text-to-video](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [fal](https://fal.ai/docs/documentation) | Operation-specific | New text-to-video requests normalize this key to KLINGTXTTOVID4. |
| Custom video endpoint · `CUSTOM_IMAGE_TO_VIDEO` | Deployment only | [Custom endpoint](https://github.com/samsarone/samsar/blob/main/utils/vast-flux2/README.md) | Custom endpoint | Requires a compatible standalone image-to-video adapter and its configured authorization. |

<details>
<summary>Additional video generation entries in the processor or client catalog (3)</summary>

These entries have limited availability.

| Model | Catalog key | Availability |
| --- | --- | --- |
| Sora 2 | `SORA2` | Present in the client video picker. The direct video worker has no matching submission handler. Choose a model with a documented route for API requests. |
| Sora 2 Pro | `SORA2PRO` | Present in the client video picker. The direct video worker has no matching submission handler. Choose a model with a documented route for API requests. |
| Hailuo 02 Standard | `HAILUO` | Present in the client video picker. The direct video worker has no matching submission handler. Choose a model with a documented route for API requests. |

</details>

<a id="speech"></a>

## Speech

Turn dialogue into narration and voice tracks.

**Request field:** tts_model / provider. [Samsar API reference](https://docs.samsar.one/external-requests#audio).

| Model / request key | Access | Supported adapters | Workflow scope | Notes |
| --- | --- | --- | --- | --- |
| OpenAI Text to Speech · `OPENAI` (setup: `OPENAI_TTS`) | [Samsar.js](https://docs.samsar.one/external-requests#audio) | [Samsar.js](https://docs.samsar.one/external-requests) · [OpenAI](https://platform.openai.com/docs/overview) · [GMICloud via GenBlaze](https://docs.gmicloud.ai/) | Express | Use OPENAI for Express speech. Native OpenAI uses gpt-4o-mini-tts. GenBlaze requires an exact model mapping. |
| Google Text to Speech · `GOOGLE` (setup: `GOOGLE_TTS`) | [Samsar.js](https://docs.samsar.one/external-requests#audio) | [Samsar.js](https://docs.samsar.one/external-requests) · [Google Cloud](https://cloud.google.com/vertex-ai/generative-ai/docs) | Express | Use GOOGLE in the Express tts_model field. |
| ElevenLabs Speech · `ELEVENLABS` | [Samsar.js](https://docs.samsar.one/external-requests#audio) | [fal](https://fal.ai/docs/documentation) | Express | Use ELEVENLABS for Express or direct speech. The standalone wizard enables fal’s eleven-v3 speech adapter. |
| Custom speech endpoint · `CUSTOM_TEXT_TO_SPEECH` | Deployment only | [Custom endpoint](https://github.com/samsarone/samsar/blob/main/utils/vast-flux2/README.md) | Custom endpoint | Select a configured standalone text-to-speech endpoint for an audio job. |
| PlayAI speech · `PLAYAI` | [Samsar.js](https://docs.samsar.one/external-requests#audio) | [Samsar.js](https://docs.samsar.one/external-requests) · [fal](https://fal.ai/docs/documentation) | Operation-specific | The direct speech worker uses fal-ai/playai/tts/v3. Express speech accepts OPENAI, GOOGLE or ELEVENLABS. |

<a id="music"></a>

## Music

Generate a backing track for your video or an audio asset.

**Request field:** backingtrack_model / model. [Samsar API reference](https://docs.samsar.one/external-requests#audio).

| Model / request key | Access | Supported adapters | Workflow scope | Notes |
| --- | --- | --- | --- | --- |
| Lyria 3 · `LYRIA3` | [Samsar.js](https://docs.samsar.one/external-requests#audio) | [Samsar.js](https://docs.samsar.one/external-requests) · [Google Cloud](https://cloud.google.com/vertex-ai/generative-ai/docs) · [fal](https://fal.ai/docs/documentation) | Express | The fal route uses google/lyria-3.5. Google’s native route depends on the configured API and model. |
| ElevenLabs Music · `ELEVENLABS_MUSIC` | [Samsar.js](https://docs.samsar.one/external-requests#audio) | [Samsar.js](https://docs.samsar.one/external-requests) · [ElevenLabs](https://elevenlabs.io/docs/overview/intro) · [fal](https://fal.ai/docs/documentation) | Express | The external music route uses fal. The worker defaults to elevenlabs/music/v2.5 on fal and music_v2_5 for native ElevenLabs. |
| AudioCraft · `AUDIOCRAFT` | [Samsar.js](https://docs.samsar.one/external-requests#audio) | [Samsar.js](https://docs.samsar.one/external-requests) · [Replicate](https://replicate.com/docs) | Operation-specific | Audio Studio and the direct music worker support this key. Express backingtrack_model accepts LYRIA3 or ELEVENLABS_MUSIC. |
| Cassette AI · `CASSETTEAI` | [Samsar.js](https://docs.samsar.one/external-requests#audio) | [Samsar.js](https://docs.samsar.one/external-requests) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Audio Studio and the direct music worker support this key. Express backingtrack_model accepts LYRIA3 or ELEVENLABS_MUSIC. |
| Custom music endpoint · `CUSTOM_TEXT_TO_MUSIC` | Deployment only | [Custom endpoint](https://github.com/samsarone/samsar/blob/main/utils/vast-flux2/README.md) | Custom endpoint | Requires a compatible configured text-to-music endpoint. |

<a id="lip-sync"></a>

## Lip sync

Match a visible speaker to a supplied audio track.

**Request field:** lip_sync_model. [Samsar API reference](https://docs.samsar.one/external-requests#video).

| Model / request key | Access | Supported adapters | Workflow scope | Notes |
| --- | --- | --- | --- | --- |
| Sync Lip Sync · `SYNCLIPSYNC` | [Samsar.js](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Enable a supported adapter and check the target deployment before selecting this model. |
| LatentSync · `LATENTSYNC` | [Samsar.js](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Enable a supported adapter and check the target deployment before selecting this model. |
| Kling Lip Sync · `KLINGLIPSYNC` | [Samsar.js](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Enable a supported adapter and check the target deployment before selecting this model. |
| Hummingbird Lip Sync · `HUMMINGBIRDLIPSYNC` | [Samsar.js](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Enable a supported adapter and check the target deployment before selecting this model. |
| Creatify Lip Sync · `CREATIFYLIPSYNC` | [Samsar.js](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Enable a supported adapter and check the target deployment before selecting this model. |

<a id="sound"></a>

## Sound effects

Add sound to an existing video or generate an audio effect.

**Request field:** sound_effect_model. [Samsar API reference](https://docs.samsar.one/external-requests#video).

| Model / request key | Access | Supported adapters | Workflow scope | Notes |
| --- | --- | --- | --- | --- |
| MMAudio V2 · `MMAUDIOV2` | [Samsar.js](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Video-conditioned sound. This is separate from the audio-only SDAUDIO route. |
| Mirelo AI · `MIRELOAI` | [Samsar.js](https://docs.samsar.one/external-requests#video) | [Samsar.js](https://docs.samsar.one/external-requests) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Video-conditioned sound. Provide a video URL and the desired sound prompt. |
| Custom sound effect endpoint · `CUSTOM_TEXT_TO_SOUND_EFFECT` | Deployment only | [Custom endpoint](https://github.com/samsarone/samsar/blob/main/utils/vast-flux2/README.md) | Custom endpoint | Generate audio with a configured standalone text-to-sound-effect endpoint. |
| Audio sound effects · `SDAUDIO` | [Samsar.js](https://docs.samsar.one/external-requests#audio) | [Samsar.js](https://docs.samsar.one/external-requests) · [fal](https://fal.ai/docs/documentation) | Operation-specific | Hosted text-to-sound-effect audio route. Different from video-conditioned MMAudio and Mirelo. |

<a id="embeddings"></a>

## Embeddings & search

Index content for semantic search and recommendations.

**Request field:** Managed embedding model. [Samsar API reference](https://docs.samsar.one/chat-api#post-chatcreate_embedding).

| Model / request key | Access | Supported adapters | Workflow scope | Notes |
| --- | --- | --- | --- | --- |
| OpenAI embedding vectors · `text-embedding-3-small` | [Samsar.js](https://docs.samsar.one/external-requests#embeddings) | [Samsar.js](https://docs.samsar.one/external-requests) · [OpenAI](https://platform.openai.com/docs/overview) | Operation-specific | The raw v2 embeddings endpoint accepts only this model. It returns 1,536 dimensions. |
| OpenAI embeddings · `text-embedding-3-large` | [Samsar.js](https://docs.samsar.one/chat-api#post-chatcreate_embedding) | [Samsar.js](https://docs.samsar.one/external-requests) · [OpenAI](https://platform.openai.com/docs/overview) | Operation-specific | Hosted search is accessed through Samsar.js. Local indexing still requires OPENAI_API_KEY; crawling URLs also requires FIRECRAWL_API_KEY. |

<a id="moderation"></a>

## Moderation

Classify content with the external moderation API.

**Request field:** model. [Samsar API reference](https://docs.samsar.one/chat-api#post-v2externalmoderation).

| Model / request key | Access | Supported adapters | Workflow scope | Notes |
| --- | --- | --- | --- | --- |
| omni-moderation-latest · `omni-moderation-latest` | [Samsar.js](https://docs.samsar.one/chat-api#post-v2externalmoderation) | [Samsar.js](https://docs.samsar.one/external-requests) · [OpenAI](https://platform.openai.com/docs/overview) | Operation-specific | Default moderation model. |
| omni-moderation-2024-09-26 · `omni-moderation-2024-09-26` | [Samsar.js](https://docs.samsar.one/chat-api#post-v2externalmoderation) | [Samsar.js](https://docs.samsar.one/external-requests) · [OpenAI](https://platform.openai.com/docs/overview) | Operation-specific | Accepted model key on the external moderation route. |
| text-moderation-latest · `text-moderation-latest` | [Samsar.js](https://docs.samsar.one/chat-api#post-v2externalmoderation) | [Samsar.js](https://docs.samsar.one/external-requests) · [OpenAI](https://platform.openai.com/docs/overview) | Operation-specific | Accepted model key on the external moderation route. |
| text-moderation-stable · `text-moderation-stable` | [Samsar.js](https://docs.samsar.one/chat-api#post-v2externalmoderation) | [Samsar.js](https://docs.samsar.one/external-requests) · [OpenAI](https://platform.openai.com/docs/overview) | Operation-specific | Accepted model key on the external moderation route. |

<a id="transcription"></a>

## Transcription

Align speech with text for transcripts and subtitles.

**Request field:** Managed transcription model. [Samsar API reference](https://docs.samsar.one/external-requests#audio).

| Model / request key | Access | Supported adapters | Workflow scope | Notes |
| --- | --- | --- | --- | --- |
| Whisper transcript alignment · `whisper-1` | [Samsar.js](https://docs.samsar.one/external-requests#audio) | [Samsar.js](https://docs.samsar.one/external-requests) · [OpenAI](https://platform.openai.com/docs/overview) | Operation-specific | Managed transcript-alignment route; not a freely selectable Express inference model. |

## Check your deployment

For hosted Express workflows, inspect `await samsar.getSupportedTextToVideoModels()`. For a standalone installation, query the same route on your processor:

```bash
curl http://localhost:3002/v1/video/supported_models
```

This endpoint describes Express workflows; it is not the complete Studio or audio catalog. Review `runtime/config/available-models.json` and **Settings → Model Adapters** for your local installation. GenBlaze routes additionally depend on the exact validated credential catalog.

The stable setup key `KIMIK3` is submitted as `kimi-k3` in inference requests. Legacy `gpt-6-astra` and `gpt-5.6-sol` records normalize to `gpt-6.2-astra`. GPT 6.1 Sol and Claude Fable 5.2 are independent choices alongside Astra and Opus. All four support `effort: "high"` or `effort: "xhigh"`; the default user inference model is Claude Fable 5.2 at High effort. Stable media keys can retain their spelling when the underlying provider model is upgraded.

Gemini supports Carbon and Neon at High thinking. Saved Argon selections resolve to Carbon. Use the [pricing tables](https://docs.samsar.one/pricing) for current Samsar charges.

## Catalog maintenance

This page is generated from the setup registry, processor model catalogs, Express allowlist and branching allowlist, with explanations in `docs/model-catalog.mjs`. It does not query providers or submit paid jobs.

```bash
node scripts/generate-model-docs.mjs
node scripts/generate-model-docs.mjs --check
```

Maintainers working in the parent workspace can also refresh the docs website snapshot with `SAMSAR_SOURCE_ROOT=.. node scripts/generate-model-docs.mjs --docs-site ../samsar-docs`. The docs website builds from that committed snapshot and does not require a sibling checkout.
