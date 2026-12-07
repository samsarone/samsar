import axios from 'axios';
import { IS_STANDALONE_DEPLOYMENT } from '../../utils/environment.jsx';
import { PURCHASE_CREDITS_ROUTE } from '../account/PurchaseCreditsPromptDialog.jsx';

export function getHelpBillingPath(user) {
  return user?.isExternalUser ? '/external/studio#credits' : PURCHASE_CREDITS_ROUTE;
}

// Older Studio endpoints return a message. Newer endpoints also send a code.
// A 402 alone can indicate a provider charge or API-key spending limit.
export function isWalletShortfall(data) {
  if (IS_STANDALONE_DEPLOYMENT) return false;
  if (data?.code) return String(data.code).toUpperCase() === 'INSUFFICIENT_CREDITS';
  if (Number.isFinite(data?.requiredCredits) && Number.isFinite(data?.availableCredits) &&
      data.availableCredits < data.requiredCredits) return true;
  const message = typeof data === 'string' ? data : data?.message || data?.error;
  if (typeof message !== 'string') return false;
  const reason = message.trim().toLowerCase();
  return /^(?:(?:insufficient|not enough) (?:generation )?credits|no credits remaining)[.!]?$/.test(reason) ||
    reason.startsWith('insufficient credits or no credits remaining') ||
    reason.startsWith('insufficient credits while charging ') ||
    reason.startsWith('insufficient credits to fund the remaining agent request') ||
    (reason.startsWith('insufficient credits for ') && reason.includes('. estimated required credits:'));
}

const generationRoutes = [
  /^(?:video_sessions|image_sessions|audio)\/request_/,
  /^video_sessions\/(?:avatar_voiceover\/generate_|restart_express_pipeline$|regenerate_frames$)/,
  /^audio\/studio\/generate$/,
  /^(?:quick_session|admaker|moviegen)\/create$/,
  /^v1\/external_users\/(?:text_to_video|image_list_to_video)$/,
  /^v2\/video\/step\/(?:text_to_video|image_to_video|image_list_to_video|[^/]+\/process_next)$/,
  /^(?:v2|v1\/video)\/(?:resume_render|retranslate_video|add_subtitles|remove_subtitles|regenerate_avatar|clone|add_outro_image|update_outro_image|update_footer_image|reroll-layers)$/,
];

function isGenerationRequest(config) {
  if (config?.method?.toLowerCase() !== 'post' || !config.url) return false;
  try {
    const processor = new URL(import.meta.env.VITE_PROCESSOR_API || 'http://localhost:3002', window.location.href);
    const url = new URL(config.url, config.baseURL || window.location.href);
    const prefix = processor.pathname.replace(/\/$/, '') + '/';
    if (url.origin !== processor.origin || !url.pathname.startsWith(prefix)) return false;
    const route = url.pathname.slice(prefix.length).replace(/\/$/, '');
    return generationRoutes.some(pattern => pattern.test(route));
  } catch {
    return false;
  }
}

export function subscribeToCreditRejections(onRejected) {
  const responses = axios.interceptors?.response;
  if (IS_STANDALONE_DEPLOYMENT || !responses) return () => {};
  let active = true;
  const id = responses.use(undefined, (error) => {
    if (active && isGenerationRequest(error.config) && isWalletShortfall(error.response?.data)) {
      onRejected();
    }
    return Promise.reject(error);
  });
  return () => {
    // Axios snapshots its interceptor chain when a request starts.
    active = false;
    responses.eject(id);
  };
}
