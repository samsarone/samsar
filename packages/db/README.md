# @samsar/db

The Samsar services share these TypeScript Mongoose definitions in standalone and production. Import the package with the Mongoose connection used by the service.

```ts
import mongoose from 'mongoose';
import { getModel, getSchema, type DocumentFor } from '@samsar/db';

const VideoSession = getModel(mongoose.connection, 'VideoSession', { service: 'generator' });
type VideoSessionDocument = DocumentFor<'VideoSession'>;

const gallery = mongoose.connection.useDb('SamsarGallery', { useCache: true });
const GalleryPublication = getModel(gallery, 'GalleryPublication', { service: 'processor' });
const activeItem = getSchema(mongoose.connection, 'ActiveSessionItem');
```

The service wrappers supply business defaults and preserve their existing exports. Each model declares the complete shared field set. Service context preserves writer-specific BSON casts, defaults and index ownership. Register one writer context per connection and model. `DocumentFor` allows fields to be absent on historical records. The production processor owns its private License model.

## Building and distributing

From the source workspace, build, test and distribute a change with:

```sh
npm --prefix samsar_db ci
npm --prefix samsar_db test
npm --prefix samsar_db run distribute
npm --prefix samsar_db run check:distribution
```

For a subsequent release, bump the package version before distribution so existing installs can distinguish the new artifact. Include the service tarballs, lockfiles and package release record together. Run `npm ci` in an existing service checkout to install the locked release. Both deployment layouts install the same compiled artifact with their service's Mongoose dependency, including in Docker builds with an isolated service context.
