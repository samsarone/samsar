import { rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== '--outDir')) {
  throw new Error('Usage: npm run build [-- --outDir DIRECTORY]');
}
const defaultDist = join(root, 'dist');
const outDir = args.length ? resolve(args[1]) : defaultDist;

// Mongoose adds optional internal type parameters between minor releases.
// Expose the inferred persisted fields using the stable Mongoose 8 signatures.
// This only transforms declarations. All runtime casting remains in Mongoose.
function publicSchemaTypes(context) {
  const factory = context.factory;
  function visit(node) {
    if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) &&
        node.argument.literal.text === 'mongoose' && node.qualifier) {
      const type = node.qualifier;
      const params = node.typeArguments;
      if (ts.isIdentifier(type) && type.text === 'DefaultTimestampProps') {
        return factory.createTypeLiteralNode(['createdAt', 'updatedAt'].map(name =>
          factory.createPropertySignature(undefined, name, undefined, factory.createTypeReferenceNode('Date'))));
      }
      // The pinned compiler emits Schema<Raw, Model, Methods, QueryHelpers,
      // Virtuals, Statics, Options, InferredDoc, HydratedDoc>. Keep InferredDoc.
      if (ts.isIdentifier(type) && type.text === 'Schema' && params?.length === 9) {
        return factory.updateImportTypeNode(node, node.argument, node.attributes, type,
          [ts.visitNode(params[7], visit)], node.isTypeOf);
      }
      if (ts.isQualifiedName(type) && ts.isIdentifier(type.left) && type.left.text === 'Types' &&
          type.right.text === 'DocumentArray' && params?.length > 1) {
        return factory.updateImportTypeNode(node, node.argument, node.attributes, type,
          [ts.visitNode(params[0], visit)], node.isTypeOf);
      }
    }
    return ts.visitEachChild(node, visit, context);
  }
  return visit;
}

function check(diagnostics) {
  if (diagnostics.length) throw new Error(ts.formatDiagnostics(diagnostics, {
    getCanonicalFileName: name => name, getCurrentDirectory: () => root, getNewLine: () => '\n',
  }));
}

const configPath = join(root, 'tsconfig.json');
const config = ts.readConfigFile(configPath, ts.sys.readFile);
if (config.error) check([config.error]);
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root, { outDir }, configPath);
check(parsed.errors);
const program = ts.createProgram(parsed.fileNames, parsed.options);
check(ts.getPreEmitDiagnostics(program));
// Source builds own dist. The release packer supplies its own empty staging
// directory. Never remove an arbitrary directory supplied on the command line.
if (outDir === defaultDist) rmSync(outDir, { recursive: true, force: true });
const result = program.emit(undefined, undefined, undefined, false, { afterDeclarations: [publicSchemaTypes] });
check(result.diagnostics);
if (result.emitSkipped) throw new Error('TypeScript skipped schema package emission.');
