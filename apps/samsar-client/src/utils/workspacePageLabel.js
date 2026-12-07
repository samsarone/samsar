import { IS_STANDALONE_DEPLOYMENT } from './environment.jsx';
import { MODEL_ADAPTERS_ACCOUNT_PANEL_KEY } from './modelAdapterPreferences.mjs';

// Keep session IDs out of the wordmark. Editor entry points, sessions and shared
// links use the same label, including bookmarks with earlier route spellings.
const labels = new Map(Object.entries({
  '': 'Create',
  create: 'Create',
  video: 'Studio',
  vidgenie: 'VidGenie',
  vidgemie: 'VidGenie',
  vidgpt: 'VidGenie',
  videogpt: 'VidGenie',
  quick_video: 'Express Editor',
  'image/studio': 'Image Editor',
  'iamge/studio': 'Image Editor',
  'audio/studio': 'Audio Studio',
  'external/studio': 'External Studio',
  session: 'Canvas Editor',
  adcreator: 'Ad Creator',
  movie_maker: 'Movie Maker',
  my_sessions: 'My Projects',
  image_sessions: 'Image Sessions',
  generations: 'Generations',
  publication: 'Publication',
  account: 'Account',
  'account/apiKeys': 'API Keys',
  'account/settings': 'Settings',
  'account/billing': 'Billing',
  'account/usage': 'Usage',
  'account/images': 'Image Library',
  'account/sounds': 'Sound Library',
  'account/scenes': 'Scene Library',
  'account/videos': 'Video Library',
  [`account/${MODEL_ADAPTERS_ACCOUNT_PANEL_KEY}`]: IS_STANDALONE_DEPLOYMENT ? 'Custom Adapters' : 'Account',
  login: 'Login',
  register: 'Sign up',
  forgot_password: 'Forgot Password',
  reset_password: 'Reset Password',
  'extension-auth': 'Extension Sign-In',
  verify: 'Verification',
  verify_email: 'Email Verification',
  create_payment: 'Checkout',
  payment_success: 'Payment confirmed',
  payment_cancel: 'Payment Failed',
}));

export function getWorkspacePageLabel({ pathname, search }, isMobile) {
  const [section = '', panel = ''] = pathname.split('/').filter(Boolean);
  const sectionKey = section.toLowerCase();
  const pageKey = `${sectionKey}/${sectionKey === 'account' ? panel : panel.toLowerCase()}`;
  if (sectionKey === 'quick_video' && isMobile) return 'VidGenie';
  if (pageKey === 'external/studio' && new URLSearchParams(search).get('request')?.trim()) {
    return 'Render status';
  }
  return labels.get(pageKey) ?? labels.get(sectionKey) ?? 'Home';
}
