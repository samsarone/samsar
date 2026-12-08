export const createSteps = [
  {
    target: 'create-prompt',
    en: 'Describe your opening scene. What should we see, and what happens next?',
    th: 'บรรยายฉากเปิดว่าอยากให้เห็นอะไร แล้วจะเกิดอะไรขึ้นต่อ',
    ja: '最初に何が映り、そのあと何が起きるかを書いてみましょう。',
  },
  {
    target: 'create-format',
    en: 'Set the video length and choose a frame that fits your screen.',
    th: 'ตั้งความยาวของวิดีโอและเลือกสัดส่วนภาพให้พอดีกับหน้าจอ',
    ja: '動画の長さと、表示する画面に合った縦横比を選びます。',
  },
  {
    target: 'create-options',
    en: 'Open video options to see which models will make your video.',
    th: 'เปิดตัวเลือกวิดีโอเพื่อดูโมเดลที่จะใช้สร้างวิดีโอ',
    ja: '動画オプションを開くと、使用するモデルを確認できます。',
  },
  {
    target: 'create-examples',
    en: 'Open a published video to watch it and see the prompt behind it.',
    th: 'เปิดวิดีโอที่เผยแพร่แล้วเพื่อรับชมและดูพรอมต์ที่ใช้สร้าง',
    ja: '公開された動画を開くと、映像と制作に使ったプロンプトを確認できます。',
  },
];

export const vidgenieSteps = [
  {
    target: 'vidgenie-video-model',
    en: 'Choose the model that animates your scenes.',
    th: 'เลือกโมเดลที่จะสร้างภาพเคลื่อนไหวในแต่ละฉาก',
    ja: 'シーンに動きをつける動画モデルを選びます。',
  },
  {
    target: 'vidgenie-duration',
    en: 'Choose the maximum length of your video.',
    th: 'เลือกความยาวสูงสุดของวิดีโอ',
    ja: '動画の長さの上限を選びます。',
  },
  {
    target: 'vidgenie-steps',
    en: 'Make the whole video in one go, or review the images before animation.',
    th: 'เลือกสร้างวิดีโอจนจบในครั้งเดียว หรือตรวจภาพก่อนนำไปทำเป็นภาพเคลื่อนไหว',
    ja: '一度に完成させるか、画像を確認してから動画にするかを選びます。',
  },
  {
    target: 'vidgenie-prompt',
    en: 'Describe the story, the look, and what moves in each scene.',
    th: 'บรรยายเรื่องราว สไตล์ภาพ และสิ่งที่เคลื่อนไหวในแต่ละฉาก',
    ja: 'ストーリーや映像の雰囲気、各シーンの動きを書きましょう。',
  },
  {
    target: 'vidgenie-images',
    en: 'Add your images in the order you want them to appear.',
    th: 'เพิ่มรูปภาพตามลำดับที่ต้องการให้ปรากฏในวิดีโอ',
    ja: '動画に使う画像を、表示したい順に追加します。',
  },
  {
    target: 'vidgenie-json',
    en: 'Edit the JSON request here to specify your render settings directly.',
    th: 'แก้ไขคำขอ JSON ตรงนี้เพื่อกำหนดค่าเรนเดอร์โดยตรง',
    ja: 'ここで JSON リクエストを編集し、レンダリング設定を直接指定できます。',
  },
  {
    target: 'vidgenie-open-project',
    en: 'Open the full project to see its settings and scene details.',
    th: 'เปิดโปรเจกต์ฉบับเต็มเพื่อดูการตั้งค่าและรายละเอียดแต่ละฉาก',
    ja: 'プロジェクトを開くと、設定や各シーンの詳細を確認できます。',
  },
  {
    target: 'vidgenie-original-request',
    en: 'See the prompt and settings used to make this video.',
    th: 'ดูพรอมต์และการตั้งค่าที่ใช้สร้างวิดีโอนี้',
    ja: 'この動画に使ったプロンプトと設定を確認できます。',
  },
  {
    target: 'vidgenie-guest',
    en: 'Sign in to make a video of your own.',
    th: 'เข้าสู่ระบบเพื่อสร้างวิดีโอของคุณเอง',
    ja: 'ログインすると、自分の動画を作成できます。',
  },
];

// The Quick route uses the Express Editor on desktop and VidGenie on mobile.
export const quickSteps = [
  {
    target: 'quick-image-model',
    en: 'Choose the model that creates your scene images.',
    th: 'เลือกโมเดลที่จะสร้างภาพสำหรับแต่ละฉาก',
    ja: '各シーンの画像を作成するモデルを選びます。',
  },
  {
    target: 'quick-duration',
    en: 'Set how long each scene stays on screen.',
    th: 'ตั้งระยะเวลาที่แต่ละฉากจะแสดงบนหน้าจอ',
    ja: '各シーンを表示する長さを設定します。',
  },
  {
    target: 'quick-narrative',
    en: 'Write your narration here, with one scene per line.',
    th: 'เขียนบทบรรยายที่นี่ โดยขึ้นบรรทัดใหม่สำหรับแต่ละฉาก',
    ja: '1 行につき 1 シーンのナレーションを書きます。',
  },
  ...vidgenieSteps,
];
