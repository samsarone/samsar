import type { Connection, InferSchemaType, Model, Schema, Types } from 'mongoose';
import type { SchemaContext } from './context.js';
import { schemas } from './registry.js';

export type { SchemaContext } from './context.js';
export { requireCredits, debitDelta, creditWrite, mirrorWrite, initializeLocalAdminCredits } from './credits.js';
export { INTERACTIVE_PUBLICATION_SCHEMA, INTERACTIVE_VIDEO_MANIFEST_SCHEMA } from './models/InteractivePublication.js';

export type SchemaName = keyof typeof schemas;
export type ModelName = {
  [Name in SchemaName]: (typeof schemas)[Name]['collection'] extends string ? Name : never
}[SchemaName];
export type SchemaFor<Name extends SchemaName> = ReturnType<(typeof schemas)[Name]['create']>;

// Collections contain records from earlier writers. A default on the current
// schema (including a writer-specific default) does not make a stored field
// mandatory on reads. Keep BSON scalars and Mongoose subdocument array methods.
// Some Mongoose 8 minors accept strings for ObjectIds on input. Read the
// hydrated element's field types so that input convenience stays out of reads.
type StoredArrayItem<ArrayType extends readonly unknown[], Item> =
  Pick<ArrayType[number], Extract<keyof Item, keyof ArrayType[number]>>;
type StoredFields<T> =
  0 extends (1 & T) ? T :
  T extends Types.DocumentArray<infer Item> ? Types.DocumentArray<StoredFields<StoredArrayItem<T, Item>>> :
  T extends Types.Array<infer Item> ? Types.Array<StoredFields<Item>> :
  T extends (infer Item)[] ? StoredFields<Item>[] :
  T extends Map<infer Key, infer Value> ? Map<Key, StoredFields<Value>> :
  T extends Record<string, unknown> ? { [Key in keyof T]?: StoredFields<T[Key]> } : T;
export type DocumentFor<Name extends SchemaName> = StoredFields<InferSchemaType<SchemaFor<Name>>>;

// Raw schemas can be embedded or registered on an application-selected database.
// Construct each with the caller's Mongoose instance to avoid cross-installation casts.
export function getSchema<Name extends SchemaName>(
  connection: Connection, name: Name, context?: SchemaContext,
): SchemaFor<Name>;
export function getSchema(connection: Connection, name: SchemaName, context: SchemaContext = {}): Schema {
  const factory: (connection: Connection, context: SchemaContext) => Schema = schemas[name].create;
  return factory(connection, context);
}

// Existing services repeatedly import the same models. Registration is scoped
// to a connection so useDb(), independent deployments and tests remain isolated.
export function getModel<Name extends ModelName>(
  connection: Connection, name: Name, context?: SchemaContext,
): Model<DocumentFor<Name>>;
export function getModel(connection: Connection, name: ModelName, context: SchemaContext = {}): Model<any> {
  const entry = schemas[name];
  if (!entry || !entry.collection) throw new Error('Unknown persisted schema: ' + name);
  if (connection.models[name]) return connection.models[name];
  const create: (connection: Connection, context: SchemaContext) => Schema = entry.create;
  return connection.model(name, create(connection, context), entry.collection);
}
