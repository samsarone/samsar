import type { Connection } from 'mongoose';
import type { SchemaContext } from './context.js';
import { videoSessionWriter } from './video-session-writer.js';

// Express and Studio historically wrote arbitrary branch metadata. Typed
// timelines retain those properties and apply frame-worker validation only
// when that worker processes the branch.
export function createBranchRenderPath(connection: Connection, context: SchemaContext) {
  const { Schema } = connection.base;
  const { frames, renderer } = videoSessionWriter(context.service);

  const timelineSchema = new Schema({
    sequenceIndex: { type: Number, required: frames },
    pathSequenceIndex: { type: Number, default: frames ? null : undefined },
    sceneIndex: { type: Number, default: frames ? null : undefined },
    layerId: { type: String, required: frames },
    duration: { type: Number, required: frames },
    durationOffset: { type: Number, required: frames },
    frames: { type: [String], default: frames || renderer ? [] : undefined },
    frameGenerationStatus: { type: String, default: frames ? 'INIT' : undefined },
    frameGenerationPending: { type: Boolean, default: frames || renderer ? false : undefined },
    frameGenerationError: { type: String, default: frames ? null : undefined },
    error: { type: String, default: frames ? null : undefined },
  }, { _id: false, strict: false });

  const audioTimelineSchema = new Schema({
    sequenceIndex: { type: Number, default: frames ? null : undefined },
    audioLayerId: { type: String, required: frames },
    pathSequenceIndex: { type: Number, default: frames ? null : undefined },
    duration: { type: Number, default: frames ? null : undefined },
    startTime: { type: Number, default: frames ? null : undefined },
    endTime: { type: Number, default: frames ? null : undefined },
    connectedLayerStartTimeOffset: { type: Number, default: frames ? null : undefined },
    connectedLayerId: { type: String, default: frames ? null : undefined },
    connectedLayerIndex: { type: Number, default: frames ? null : undefined },
    sceneIndex: Number,
  }, { _id: false, strict: false });

  const thumbnailSchema = new Schema({
    timelineIndex: { type: Number, default: frames || renderer ? null : undefined },
    layerId: { type: String, default: frames || renderer ? null : undefined },
    pathSequenceIndex: { type: Number, default: frames || renderer ? null : undefined },
    sceneIndex: { type: Number, default: frames || renderer ? null : undefined },
    framePath: { type: String, default: frames || renderer ? null : undefined },
    divergenceSceneIndex: { type: Number, default: frames || renderer ? null : undefined },
    selectionTrailIndex: { type: Number, default: frames || renderer ? null : undefined },
    reason: { type: String, default: frames || renderer ? null : undefined },
  }, { _id: false, strict: false });

  const branchRenderPathSchema = new Schema({
    pathId: { type: String, required: frames || renderer },
    branchingHint: { type: String, default: frames || renderer ? null : undefined },
    branchingDescription: { type: String, default: frames || renderer ? null : undefined },
    branchPointId: { type: String, default: frames || renderer ? null : undefined },
    divergenceSceneIndex: { type: Number, default: frames || renderer ? null : undefined },
    switchAtSeconds: { type: Number, default: frames || renderer ? null : undefined },
    duration: { type: Number, required: frames, default: renderer ? 0 : undefined },
    timeline: { type: [timelineSchema], default: frames || renderer ? [] : undefined },
    audioTimeline: { type: [audioTimelineSchema], default: frames || renderer ? [] : undefined },
    frameGenerationStatus: { type: String, default: frames || renderer ? 'INIT' : undefined },
    frameGenerationPending: { type: Boolean, default: frames || renderer ? false : undefined },
    frameGenerationError: { type: String, default: frames || renderer ? null : undefined },
    videoGenerationStatus: { type: String, default: frames || renderer ? 'INIT' : undefined },
    videoGenerationPending: { type: Boolean, default: frames || renderer ? false : undefined },
    videoGenerationError: { type: String, default: frames || renderer ? null : undefined },
    videoLink: { type: String, default: frames || renderer ? null : undefined },
    remoteURL: { type: String, default: frames || renderer ? null : undefined },
    thumbnailPath: { type: String, default: frames || renderer ? null : undefined },
    thumbnailUrl: { type: String, default: frames || renderer ? null : undefined },
    thumbnailUploadError: { type: String, default: frames || renderer ? null : undefined },
    thumbnailSource: { type: thumbnailSchema, default: frames || renderer ? null : undefined },
    videoGenerationCompletedAt: { type: Date, default: renderer ? null : undefined },
  }, { _id: false, strict: false });

  return branchRenderPathSchema;
}
