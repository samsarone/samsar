import type { Connection, Schema, SchemaType } from 'mongoose';

// Mongoose 8.4 exposes its element path directly. Later 8.x versions added
// getEmbeddedSchemaType() for the same operation.
function arrayElement(path: SchemaType): SchemaType | undefined {
  const array = path as SchemaType & { $embeddedSchemaType?: SchemaType; caster?: SchemaType };
  return array.getEmbeddedSchemaType?.() ?? array.$embeddedSchemaType ?? array.caster;
}

// A service that previously read these subdocuments as opaque BSON must
// still be able to round-trip sparse records. Build a separate schema for
// those placements so their defaults and validation never affect owned layers.
export function preserveSparsePayload<T extends Schema>(schema: T): T {
  schema.set('strict', false);
  function preservePath(path: SchemaType) {
    path.default(undefined);
    path.required(false);
    path.validators.length = 0;
    if (path.schema) preserveSparsePayload(path.schema);
    else {
      const element = arrayElement(path);
      if (element) preservePath(element);
    }
  }
  schema.eachPath((_name, path) => preservePath(path));
  return schema;
}

// Some services historically read these fields as arbitrary BSON. A document
// still gets a Mongoose subdocument so dot updates and change tracking work.
// When an entry is a scalar/legacy BSON value, use the original caster.
// Mongoose exposes its two validation methods on SchemaType at runtime.
type RuntimePath = SchemaType & {
  doValidate: (...args: unknown[]) => unknown;
  doValidateSync: (...args: unknown[]) => unknown;
};

function isDocument(value: unknown): boolean {
  return value != null && typeof value === 'object' &&
    (Object.getPrototypeOf(value) === Object.prototype ||
      Object.getPrototypeOf(value) === null || '$isSubdocument' in value);
}

export function preserveOpaqueValues(connection: Connection, path: SchemaType, previouslyMixedArray = false) {
  const { Schema } = connection.base;
  const oldArray = new Schema({ [path.path]: [Schema.Types.Mixed] }).path(path.path) as RuntimePath;
  const mixed = arrayElement(oldArray) as RuntimePath;
  function preserve(field: SchemaType, isRoot = false) {
    const runtime = field as RuntimePath;
    const originalCast = field.cast.bind(field);
    const legacy = isRoot && previouslyMixedArray ? oldArray : mixed;
    field.cast = (...args: Parameters<SchemaType['cast']>) => {
      const [value] = args;
      const structured = field.instance === 'Array'
        ? Array.isArray(value) && (!field.schema || value.every(item => item == null || isDocument(item)))
        : field.schema && isDocument(value);
      return structured ? originalCast(...args) : legacy.cast(...args);
    };
    // The historical opaque payload never ran embedded validators.
    runtime.doValidate = legacy.doValidate.bind(legacy);
    runtime.doValidateSync = legacy.doValidateSync.bind(legacy);
    if (field.schema) field.schema.eachPath((_name, child) => preserve(child));
    const element = arrayElement(field) as RuntimePath | undefined;
    if (element) {
      element.doValidate = mixed.doValidate.bind(mixed);
      element.doValidateSync = mixed.doValidateSync.bind(mixed);
      if (!field.schema) preserve(element);
    }
  }
  preserve(path, true);
}
