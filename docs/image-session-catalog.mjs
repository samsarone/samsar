// Studio session controllers pass model keys to the image worker. Public
// text-to-image uses ImageAPI's smaller allowlist, and its edit utilities
// choose their own model. Keep these route differences visible in discovery.
const sessionImageRoutes = [
  ['DALLE3', 'DALL·E 3', 'openai'],
  ['IMAGEN3', 'Imagen 3', 'googleCloud'],
  ['IMAGEN3FLASH', 'Imagen 3 Fast', 'googleCloud'],
  ['FLUX1PRO', 'FLUX.1 Pro', 'fal'],
  ['FLUX1DEV', 'FLUX.1 Dev', 'fal'],
  ['FLUX1.1PRO', 'FLUX 1.1 Pro', 'fal'],
  ['FLUX1.1ULTRA', 'FLUX 1.1 Ultra', 'fal'],
  ['RECRAFTV3', 'Recraft V3', 'fal'],
  ['RECRAFT20B', 'Recraft 20B', 'fal'],
  ['IDEOGRAMV3', 'Ideogram V3', 'fal'],
];

const standaloneFalImageRoutes = [
  ['SDV3.5', 'Stable Diffusion 3.5'],
  ['SANA', 'Sana'],
  ['SANA4.5B', 'Sana 4.8B'],
  ['SANASPRINT', 'Sana Sprint'],
  ['PHOTON', 'Luma Photon'],
  ['PHOTONFLASH', 'Luma Photon Flash'],
  ['LUMINAV2', 'Lumina Image v2'],
  ['REVE', 'Reve key (Lumina Image v2 endpoint)'],
  ['HIDREAMI1', 'HiDream I1'],
  ['HUNYUAN', 'Hunyuan Image'],
  ['IMAGEN4', 'Imagen 4'],
  ['FLITE', 'F-Lite'],
];

const sessionEditNote = 'The authenticated Studio session accepts this edit key. The public enhancement, branding and image-set endpoints select Nano Banana 2 Edit.';
const standaloneFalNote = 'Submit through a standalone Studio session using a Fal key. Hosted Fal billing requires a verified tariff for the submitted configuration.';

export function enrichImageSessionCatalog(rows) {
  const existing = new Map(rows.map(row => [row.key, row]));
  function addRoute(key, label, modality, adapters, scope, note, accessLabel) {
    let row = existing.get(key);
    if (!row) {
      row = { key, requestKey: key, modality, express: false, branching: false };
      rows.push(row);
      existing.set(key, row);
    }
    Object.assign(row, { label, adapters, scope, hosted: false, note, accessLabel, docs: '/models#studio-image-sessions' });
  }

  for (const [key, label, adapter] of sessionImageRoutes) {
    addRoute(key, label, 'image', [adapter], 'session',
      'The authenticated Studio generation endpoint accepts this key for an existing layer. The public text-to-image endpoint has a separate model allowlist.', 'Studio session');
  }
  for (const [key, label] of standaloneFalImageRoutes) {
    const note = key === 'REVE' ? 'The worker sends this key to Fal’s Lumina Image v2 endpoint. ' + standaloneFalNote : standaloneFalNote;
    addRoute(key, label, 'image', ['fal'], 'byok', note, 'Standalone with Fal');
  }

  addRoute('GEMMA3', 'Gemma 3 image generation', 'image', [], 'gated',
    'The image worker has an incomplete submission handler for this key.', 'Unavailable');
  addRoute('FLUX1.1PROREDUX', 'FLUX 1.1 Pro Redux', 'image-edit', ['fal'], 'session', sessionEditNote, 'Studio session');
  addRoute('BRIA_BACKGROUNDREMOVE', 'Bria Background Removal', 'image-edit', ['fal'], 'session', sessionEditNote, 'Studio session');
  addRoute('FLUX1PROFILL', 'FLUX.1 Pro Fill', 'image-edit', ['fal'], 'byok', standaloneFalNote, 'Standalone with Fal');
  addRoute('FLUX1.1PROULTRAREDUX', 'FLUX 1.1 Pro Ultra Redux', 'image-edit', ['fal'], 'byok', standaloneFalNote, 'Standalone with Fal');
  addRoute('NANOBANANAEDIT', 'Nano Banana Edit (legacy key)', 'image-edit', ['googleCloud', 'fal'], 'session',
    'The Studio image worker accepts this legacy Nano Banana 2 Edit key. Use NANOBANANA2EDIT for current sessions.', 'Studio session');

  for (const key of ['BRIA_ERASER', 'BRIA_GENFILL', 'NANOBANANAPROEDIT', 'GPTIMAGE2.5EDIT']) {
    const row = existing.get(key);
    const alias = key === 'GPTIMAGE2.5EDIT' ? 'GPTIMAGE2.6EDIT and GPTIMAGE2.5EDIT both select GPT Image 2.6 Sunburst (High). Older Studio selections using GPTIMAGE1EDIT resolve to the same model. ' : '';
    Object.assign(row, { hosted: false, docs: '/models#studio-image-sessions', accessLabel: 'Studio session', note: alias + sessionEditNote,
      adapters: row.adapters.filter(adapter => adapter !== 'samsar') });
  }
  Object.assign(existing.get('NANOBANANA2EDIT'), {
    docs: '/image-api#post-imageenhance', accessLabel: 'Hosted edit utilities',
    note: 'Enhance, remove branding and add image set all select this model. The Studio picker also exposes it for prompt edits. GMICloud supports individual edits in standalone installations.',
  });
  Object.assign(existing.get('QWENIMAGE3PRO'), {
    hosted: true, docs: '/image-api#post-imagetext_to_image', accessLabel: 'Conditional API route',
    note: 'Standalone and explicitly routed hosted deployments accept this key with eligible native Alibaba pay-as-you-go credentials. The worker submits one 1K-class output per call.',
  });
  for (const [key, detail] of [
    ['NANOBANANA2', 'Default model on the public text-to-image endpoint.'],
    ['NANOBANANAPRO', 'The public text-to-image endpoint and eligible video workflows accept this key. Fal routes the Pro key to Nano Banana 2.'],
  ]) {
    existing.get(key).note = detail + ' GMICloud routing requires a validated standalone mapping.';
  }
  existing.get('GPTIMAGE2.5').note = 'Submit GPTIMAGE2.6 for GPT Image 2.6 Sunburst (High). Discovery uses GPTIMAGE2.5 and older Studio selections using GPTIMAGE1 resolve to the same model. OpenAI supports hosted per-call billing. Direct Fal generation requires a standalone provider key or a prepaid workflow.';
  return rows;
}
