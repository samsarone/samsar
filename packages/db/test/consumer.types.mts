import type { Connection, Model, Types } from 'mongoose';
import { getModel, getSchema, type DocumentFor, type ModelName, type SchemaName } from '@samsar/db';

declare const connection: Connection;
declare const video: DocumentFor<'VideoSession'>;
declare const account: DocumentFor<'User'>;

function seconds(value: number | null | undefined) { return value; }
function objectId(value: Types.ObjectId | null | undefined) { return value; }

const layer = video.layers?.[0];
seconds(layer?.duration);
objectId(layer?.imageSession?.userId);
seconds(account.generationCredits);
seconds(account.createDefaults?.duration);

// @ts-expect-error A render layer duration is numeric.
if (layer) layer.duration = '12';
// @ts-expect-error The embedded image-session owner is stored as a BSON ObjectId.
if (layer?.imageSession) layer.imageSession.userId = 'plaintext-id';
// @ts-expect-error Persisted account balances are numeric.
account.generationCredits = '0';
// @ts-expect-error The nested creation duration accepts numbers.
account.createDefaults!.duration = '60';

const videoModel = getModel(connection, 'VideoSession');
const userModel = getModel(connection, 'User');
const hydrated = videoModel.hydrate({});
const hydratedLayer = hydrated.layers?.[0];
seconds(hydratedLayer?.duration);
objectId(hydrated._id);
// @ts-expect-error The model's hydrated documents preserve nested field types.
if (hydratedLayer) hydratedLayer.duration = true;
// @ts-expect-error Unknown persisted user fields do not gain a declaration.
userModel.hydrate({}).unknownBillingPath;

const modelName: ModelName = 'AssistantWorkspace';
const schemaName: SchemaName = 'ActiveSessionItem';
getModel(connection, modelName);
getSchema(connection, schemaName);
// @ts-expect-error Embedded schemas cannot be registered as persisted models via this API.
getModel(connection, schemaName);
// @ts-expect-error A misspelled model name cannot create a new collection.
getModel(connection, 'VideoSessions');

// Legacy processor jobs can omit rowLocked. Workers narrow it before using a boolean.
const imageJobs: Model<DocumentFor<'ImageGeneration'>> = getModel(connection, 'ImageGeneration');
const previousJob = imageJobs.hydrate({});
const lock: boolean | null | undefined = previousJob.rowLocked;
if (typeof lock === 'boolean') lock.valueOf();
// @ts-expect-error The express default does not guarantee a value in every writer's old rows.
const definitelyLocked: boolean = previousJob.rowLocked;
