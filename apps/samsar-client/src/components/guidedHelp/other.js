function guide(page, route, ...steps) {
  return { page, matches: (pathname) => route.test(pathname), steps };
}

function step(target, en, th, ja) {
  return { target, en, th, ja };
}

const loginSteps = [
  step('login-google', 'Sign in with Google if that’s how you created your account.', 'หากสมัครด้วย Google ให้ลงชื่อเข้าใช้ด้วยบัญชี Google เดิม', 'Googleで登録した場合は、同じGoogleアカウントでログインします。'),
  step('login-email', 'Use the account configured for this installation.', 'ใช้บัญชีที่ตั้งค่าไว้สำหรับระบบนี้', 'この環境用に設定したアカウントでログインします。'),
];
const registerSteps = [
  step('register-google', 'Use Google to sign up, or enter your email below.', 'สมัครด้วย Google หรือกรอกอีเมลด้านล่าง', 'Googleで登録するか、下のフォームにメールアドレスを入力します。'),
];
const recoverSteps = [
  step('recover-email', 'Use your account email to receive a reset link.', 'กรอกอีเมลของบัญชีเพื่อรับลิงก์รีเซ็ตรหัสผ่าน', '登録したメールアドレスで再設定リンクを受け取れます。'),
];

export const otherGuides = [
  guide('settings', /^\/account\/settings(?:\/|$)/i,
    step('settings-tabs', 'Choose a tab to change defaults, fonts, or voices.', 'เลือกแท็บเพื่อเปลี่ยนค่าเริ่มต้น แบบอักษร หรือเสียงพูด', 'タブを選んでデフォルト設定・フォント・音声を変更できます。'),
    step('settings-help', 'Turn tips on or replay the ones you’ve seen.', 'เปิดคำแนะนำหรือดูคำแนะนำที่เคยเห็นอีกครั้ง', 'ヒントの表示を切り替えたり、最初から見直したりできます。'),
    step('settings-language', 'Choose the language for menus and tips.', 'เลือกภาษาของเมนูและคำแนะนำ', 'メニューやヒントの表示言語を選べます。')),
  guide('billing', /^\/account\/billing\/?$/i,
    step('billing-amount', 'Enter a dollar amount to see how many credits it buys.', 'ระบุจำนวนเงินเป็นดอลลาร์เพื่อดูจำนวนเครดิตที่จะได้รับ', 'ドル単位で金額を入力すると、購入できるクレジット数が表示されます。'),
    step('billing-providers', 'See which providers handle billing for this installation.', 'ดูว่าผู้ให้บริการใดเรียกเก็บเงินสำหรับระบบนี้', 'この環境で利用料を請求するプロバイダーを確認できます。')),
  guide('account', /^\/account(?:\/account)?\/?$/i,
    step('account-assistant', 'Choose which model answers your assistant questions.', 'เลือกโมเดลที่จะตอบคำถามในผู้ช่วย', 'アシスタントの回答に使うモデルを選べます。')),
  guide('api-keys', /^\/account\/apiKeys\/?$/i,
    step('account-key-expiry', 'Choose how long the new API key stays valid.', 'เลือกระยะเวลาใช้งานของคีย์ API ใหม่', '新しいAPIキーの有効期間を選べます。')),
  guide('usage', /^\/account\/usage\/?$/i,
    step('account-usage', 'See how many API calls appear on this page of your usage log.', 'ดูจำนวนการเรียก API ในหน้าประวัติการใช้งานนี้', 'このページの利用履歴に含まれるAPI呼び出し回数です。')),
  guide('image-library', /^\/account\/images\/?$/i,
    step('account-image-empty', 'Images you generate appear in this library.', 'ภาพที่สร้างจะแสดงในคลังนี้', '生成した画像はこのライブラリに表示されます。'),
    step('account-image', 'Open an image for a closer look.', 'เปิดภาพเพื่อดูแบบขยาย', '画像を開くと拡大して確認できます。')),
  guide('sound-library', /^\/account\/sounds\/?$/i,
    step('account-audio-search', 'Search your audio library for a track.', 'ค้นหาแทร็กในคลังเสียง', '音声ライブラリからトラックを検索できます。')),
  guide('video-library', /^\/account\/(?:scenes|videos)\/?$/i,
    step('account-scene-search', 'Search the library for a clip.', 'ค้นหาคลิปในคลังวิดีโอ', 'ライブラリからクリップを検索できます。')),
  guide('adapters', /^\/account\/model-adapters\/?$/i,
    step('account-custom-models', 'Add a custom image model for Studio and VidGenie.', 'เพิ่มโมเดลภาพของคุณสำหรับ Studio และ VidGenie', 'StudioとVidGenieで使うカスタム画像モデルを追加できます。'),
    step('account-adapters', 'See which adapter each model tries first.', 'ดูว่าแต่ละโมเดลเรียกใช้อะแดปเตอร์ใดก่อน', '各モデルが最初に使うアダプターを確認できます。')),
  guide('projects', /^\/my_sessions\/?$/i,
    step('project-filters', 'Find projects by render status, aspect ratio, or publication status.', 'ค้นหาโปรเจกต์ตามสถานะการเรนเดอร์ อัตราส่วนภาพ หรือสถานะการเผยแพร่', 'レンダリング状況・縦横比・公開状況でプロジェクトを絞り込めます。'),
    step('project-open', 'Open a project to continue editing.', 'เปิดโปรเจกต์เพื่อแก้ไขต่อ', 'プロジェクトを開いて編集を再開できます。')),
  guide('image-projects', /^\/image_sessions\/?$/i,
    step('image-session-create', 'Start an image project and choose its aspect ratio.', 'เริ่มโปรเจกต์ภาพใหม่แล้วเลือกอัตราส่วนภาพ', '画像プロジェクトを作成し、縦横比を選べます。')),
  guide('generations', /^\/generations\/?$/i,
    step('generation-search', 'Find an image or video by its prompt, model, or project.', 'ค้นหาภาพหรือวิดีโอด้วยพรอมต์ โมเดล หรือชื่อโปรเจกต์', 'プロンプト・モデル・プロジェクトで画像や動画を検索できます。')),
  guide('external-studio', /^\/external\/studio\/?$/i,
    step('external-prompt', 'Describe the video you want to make.', 'บรรยายวิดีโอที่ต้องการสร้าง', '作りたい動画の内容を入力します。'),
    step('external-frames', 'Upload images in the order they should appear.', 'อัปโหลดภาพตามลำดับที่ต้องการให้แสดง', '動画に表示したい順番で画像をアップロードします。'),
    step('external-credits', 'Choose a credit pack for this account.', 'เลือกแพ็กเครดิตสำหรับบัญชีนี้', 'このアカウント用のクレジットパックを選べます。')),
  guide('ad-creator', /^\/adcreator(?:\/|$)/i,
    step('ad-photos', 'Add the product photos you want in your ad.', 'เพิ่มภาพสินค้าที่ต้องการใช้ในโฆษณา', '広告に使う商品写真を追加します。'),
    step('ad-brief', 'Describe the product and who the ad is for.', 'บรรยายสินค้าและระบุกลุ่มเป้าหมายของโฆษณา', '商品と広告を届けたい相手について入力します。')),
  guide('movie-maker', /^\/movie_maker(?:\/|$)/i,
    step('movie-brief', 'Describe your story or paste a transcript.', 'เล่าเรื่องที่ต้องการสร้างหรือวางบทพูด', '物語の内容を入力するか、台本を貼り付けます。')),
  guide('canvas-editor', /^\/session\/[^/]+\/?$/i,
    step('legacy-edit-tools', 'Use these tools to select, draw, or upload an image.', 'ใช้เครื่องมือเหล่านี้เพื่อเลือก วาด หรืออัปโหลดภาพ', 'ここで画像の選択・描画・アップロードができます。')),
  guide('payment', /^\/create_payment\/?$/i,
    step('payment-options', 'Switch between subscription plans and one-time credits.', 'สลับระหว่างแพ็กเกจสมาชิกกับการซื้อเครดิตครั้งเดียว', '月額プランとクレジットの都度購入を切り替えられます。')),
  guide('receipt', /^\/payment_success\/?$/i,
    step('receipt-refresh', 'Refresh to check whether your credits have arrived.', 'รีเฟรชเพื่อตรวจสอบว่าได้รับเครดิตแล้วหรือยัง', '更新してクレジットの反映状況を確認できます。')),
  guide('publication', /^\/publication\/[^/]+\/?$/i,
    step('publication-amount', 'This amount is the number of tokens in the burn request.', 'จำนวนนี้คือจำนวนโทเคนในคำขอเบิร์น', 'ここで指定したトークン数がバーンのリクエストに含まれます。')),
  guide('login', /^\/login\/?$/i, ...loginSteps),
  guide('register', /^\/register\/?$/i, ...registerSteps),
  guide('recover-password', /^\/forgot_password\/?$/i, ...recoverSteps),
  guide('extension-auth', /^\/extension-auth\/?$/i, ...loginSteps, ...registerSteps, ...recoverSteps),
  guide('reset-password', /^\/reset_password\/?$/i,
    step('reset-email', 'Use the email address that received the reset link.', 'ใช้อีเมลที่ได้รับลิงก์รีเซ็ตรหัสผ่าน', '再設定リンクが届いたメールアドレスを入力します。'),
    step('reset-resend', 'Request a fresh link if yours has expired.', 'ขอลิงก์ใหม่ได้หากลิงก์เดิมหมดอายุ', 'リンクの有効期限が切れたら、再送を依頼できます。')),
];
