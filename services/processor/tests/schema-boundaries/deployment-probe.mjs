// The parent sends this module on stdin in an isolated service directory.
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

const [service, edition] = process.argv.slice(2);
const exported = await import('./src/schema/Publication.js');
const Publication = service === 'processor' ? exported.Publication : exported.default;
assert.equal(Publication, mongoose.model('Publication'));
assert.equal(Publication.collection.name, 'publications');

const id = new mongoose.Types.ObjectId();
const publication = Publication.hydrate({ _id: id, sessionId: id.toHexString(), title: 'Original' });
publication.title = 'Edited';
assert.deepEqual(publication.getChanges().$set.title, 'Edited');
assert.equal(publication.toObject()._id.toHexString(), id.toHexString());
assert.equal(publication.sessionId, id.toHexString());

if (service === 'processor') {
  const { Comment } = exported;
  assert.equal(Comment, mongoose.model('Comment'));
  assert.equal(Comment.collection.name, 'comments');
  const comment = new Comment({ publicationId: id.toHexString(), text: 'Scene', createdBy: id, creatorHandle: 'director' });
  await comment.validate();
  assert.ok(comment.publicationId.equals(id));
  assert.equal(comment.likes.count, 0);

  const { generationModelsSchema } = await import('./src/schema/publication/GenerationModels.js');
  const evidence = { image: 'layer', video: 'session', inference: 'unavailable' };
  const attribution = { version: 1, source: 'session', image: ['IMAGEN4'], evidence };
  const embedded = new mongoose.Schema({ attribution: generationModelsSchema });
  const Attribution = mongoose.model('SchemaBoundaryAttribution', embedded);
  const fixture = new Attribution({ attribution });
  await fixture.validate();
  publication.generationModels = attribution;
  assert.deepEqual(publication.generationModels.toObject(), fixture.attribution.toObject());
  assert.equal(Object.hasOwn(fixture.attribution.toObject(), '_id'), false);
  fixture.attribution.source = 'invalid';
  await assert.rejects(fixture.validate(), error => error.errors['attribution.source']?.kind === 'enum');

  if (edition === 'standalone') {
    await assert.rejects(import('./src/schema/License.js'), error =>
      error.code === 'ERR_MODULE_NOT_FOUND' && error.url === new URL('./src/schema/License.js', import.meta.url).href);
    assert.equal(mongoose.modelNames().includes('License'), false);
  } else {
    const { default: License } = await import('./src/schema/License.js');
    assert.equal(License, mongoose.model('License'));
    const license = new License({ licenseKey: 'schema-test' });
    await license.validate();
    assert.equal(license.isActivated, false);
  }
}
assert.equal(mongoose.connection.readyState, 0);
