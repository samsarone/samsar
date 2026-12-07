import { createSteps, quickSteps, vidgenieSteps } from './create.js';
import { studioSteps } from './studio.js';
import { imageSteps, audioSteps } from './editors.js';
import { otherGuides } from './other.js';

const shareSteps = studioSteps.filter(step => step.target === 'studio-shared-access');
export function stepsFor(pathname, user) {
  const path = pathname.toLowerCase().replace(/\/+$/, '');
  if (path === '/create') return createSteps;
  if (/^\/video\/share\//.test(path) || (!user?._id && /^\/video\/collab\//.test(path))) return shareSteps;
  if (/^\/video(\/|$)/.test(path)) return studioSteps;
  if (/^\/(vidgenie|vidgpt|videogpt|vidgemie)(\/|$)/.test(path)) return vidgenieSteps;
  if (/^\/quick_video(\/|$)/.test(path)) return quickSteps;
  if (/^\/(image|iamge)\/studio\/[^/]+$/.test(path)) return imageSteps;
  if (path === '/audio/studio') return audioSteps;
  return otherGuides.find(guide => guide.matches(pathname))?.steps || [];
}

export const labels = {
  en: {
    hide: 'Hide all tips', next: 'Next', done: 'Got it',
    ideas: 'Need an idea? Ask the assistant for a starting point.',
    assistant: 'Open assistant', credits: 'This request needs more credits. Add credits in Billing to continue.',
    billing: 'Open billing',
  },
  th: {
    hide: 'ซ่อนคำแนะนำทั้งหมด', next: 'ถัดไป', done: 'เข้าใจแล้ว',
    ideas: 'กำลังหาไอเดียอยู่ไหม? ลองถามผู้ช่วยว่าจะเริ่มจากตรงไหนดี',
    assistant: 'เปิดผู้ช่วย', credits: 'เครดิตไม่พอสำหรับคำขอนี้ เติมเครดิตที่หน้าการเรียกเก็บเงินเพื่อดำเนินการต่อ',
    billing: 'เปิดหน้าการเรียกเก็บเงิน',
  },
  ja: {
    hide: 'すべてのヒントを非表示', next: '次へ', done: 'わかりました',
    ideas: 'アイデアに迷ったら、何から始めるかアシスタントに相談してみましょう。',
    assistant: 'アシスタントを開く', credits: 'この操作にはクレジットが足りません。請求ページで追加できます。',
    billing: '請求ページを開く',
  },
};
