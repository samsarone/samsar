import { getDeploymentEdition } from './Environment.js';

let core;
try {
  core = import.meta.resolve('@samsar/music-video-core/scene-images');
} catch (error) {
  if (!['ERR_MODULE_NOT_FOUND', 'ERR_PACKAGE_PATH_NOT_EXPORTED'].includes(error.code)) throw error;
}

export function supportsMusicVideoImages() {
  return Boolean(core) && getDeploymentEdition() === 'production';
}

let store;

function validScore(score) {
  return Number.isInteger(score) && score >= 0 && score <= 100;
}

// The asset, grounded description and score belong to the same paid attempt.
// An older cinematic description is not a grounded review of that frame.
async function reviewSavedImage(row, imagePath, scene, { Model, match, checkpoint, quality }) {
  const cached = checkpoint.groundedReview || {};
  async function save(key, value) {
    const field = 'imageBillingSavedResult.result.groundedReview.' + key;
    try {
      const write = await Model.updateOne({ ...match, [field]: null }, { $set: { [field]: value } });
      if (!write.matchedCount) throw new Error('Scene image review changed before delivery.');
    } catch (error) {
      // A lost write or lease is a delivery retry, never a failed quality review.
      error.imageBillingPending = true;
      throw error;
    }
  }
  let description = cached.description;
  if (!description?.trim()) {
    description = (await quality.describe(row, imagePath))?.trim();
    if (!description) throw new Error('Missing grounded scene image description.');
    await save('description', description);
  }
  let score = cached.score;
  if (score == null) {
    score = await quality.score(row, description, scene.themeStyle);
    if (!validScore(score)) throw new Error('Invalid grounded scene image score.');
    await save('score', score);
  }
  if (!validScore(score)) throw new Error('Invalid saved scene image score.');
  return { src: imagePath, description, score, threshold: quality.threshold(row) };
}

export async function prepareMusicVideoImage(row, { Model, persistAsset, quality, checkpoint, resolveSubmission, sessions }) {
  const filter = { _id: row._id, pipelineType: 'T2MV', musicVideoPublishedAt: null };
  const match = checkpoint?.image ? { ...filter, 'imageBillingSavedResult.result.image': checkpoint.image,
    'imageBillingSavedResult.attempt': row.imageBillingSavedResult.attempt } : filter;
  async function defer(milliseconds) {
    await Model.updateOne(match, { $set: { rowLocked: false, nextAttemptAfter: new Date(Date.now() + milliseconds) } });
  }

  try {
    sessions ??= await (store ??= import(core).then(module => module.createSceneImageStore(Model.db)));
    const scene = await sessions.dispatchState(row);
    if (scene.status === 'wait') {
      await defer(5000);
      return false;
    }
    let outcome = scene;
    if (scene.status === 'ready') {
      const reviewRequest = { ...(row.toObject?.() ?? row), ...scene.inference };
      const passes = (row.failureHistory || []).map(entry => entry.filterPass).filter(Boolean);
      let selected;
      let error = 'Scene image generation failed.';
      if (checkpoint?.image) {
        await resolveSubmission(row, 'COMPLETED');
        let pass;
        try {
          const imagePath = await persistAsset(checkpoint.image, String(row.musicVideoSessionId));
          pass = await reviewSavedImage(reviewRequest, imagePath, scene, { Model, match, checkpoint, quality });
        } catch (cause) {
          if (cause.imageBillingPending) throw cause;
          if ((row.musicVideoDeliveryAttempts || 0) < 3) {
            await Model.updateOne(match, { $inc: { musicVideoDeliveryAttempts: 1 } });
            throw cause;
          }
          error = 'Could not deliver and score the generated scene image.';
        }
        if (pass) {
          passes.push(pass);
          if (pass.score >= pass.threshold) selected = { pass, threshold: pass.threshold };
          else {
            if (await quality.retry(reviewRequest, pass, match)) return false;
            selected = quality.fallback(row, passes);
            error = 'No scene image met the grounded quality threshold.';
          }
        }
      } else if (![row.generationStatus, row.apiGenerationStatus].some(value =>
        ['FAILED', 'CANCELLED', 'COMPLETED'].includes(value))) {
        return true;
      } else if (row.lastFailureSource === 'image_generation_max_failures') {
        selected = quality.fallback(row, passes);
      }

      outcome = selected ? { status: 'completed', imagePath: selected.pass.src, imageDescription: selected.pass.description,
        score: selected.pass.score, scoreThreshold: selected.threshold, filterPasses: passes }
        : { status: 'failed', error, filterPasses: passes };
      if (!await sessions.publish(row, outcome)) {
        await defer(5000);
        return false;
      }
    }
    const terminal = { completed: 'COMPLETED', failed: 'FAILED', stopped: 'CANCELLED' }[outcome.status];
    if (!terminal) throw new Error('Unexpected music-video image state.');
    const now = new Date();
    await Model.updateOne(match, { $set: { generationStatus: terminal, apiGenerationStatus: terminal,
      imageDeliveryPending: false, rowLocked: false, musicVideoPublishedAt: now, expireAt: now,
      ...(outcome.imagePath && { resultUrl: outcome.imagePath }) } });
  } catch (error) {
    // Delivery retries resume the saved result; only a scored rejection can schedule another image.
    error.imageBillingPending = true;
    await defer(15000).catch(() => {});
    throw error;
  }
  return false;
}
