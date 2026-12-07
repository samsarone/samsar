# Schema boundary tests

Run the suites from the source workspace with the normal service dependencies installed.

```sh
npm --prefix samsar_processor run test:schema-boundaries
```

| Group | Command suffix | What it exercises |
| --- | --- | --- |
| Model behavior and compatibility | `-- offline` | Real service imports, BSON round trips between separate processes, defaults, validation, query projections, positional writes, and locked local dependency inputs. |
| Deployment snapshots | `-- snapshots` | Runs the image assertions on the host against each service’s locked schema archive. From the source workspace it syncs fresh temporary contexts for both editions and applies the production processor overlay. Set `SAMSAR_SCHEMA_WORKSPACE` to a deployment checkout to test that checkout directly. |
| MongoDB integration | `-- mongo` | Service writes and retries against a temporary MongoDB, including rollback, billing, queue ownership, and restarting the assistant worker. |
| Built Docker images | `-- images` | Schema imports and behavior inside the locally built images for all nine stand-alone consumers and all ten production consumers. |

The default command runs every group and exits nonzero if any group fails. The snapshot and image assertions check the current source contract, so an older deployed schema can produce a meaningful failure.

To build and probe the current source for all 19 service images, run
`bash samsar_processor/tests/schema-boundaries/current-source-images.sh` from the source workspace.
This uses the deployment sync filters, Dockerfiles and temporary image tags, then removes the fixtures.
Use `--contexts-only` to verify the synced archives and locks. Use `--snapshots` to also run the schema
probes on the host using each temporary context’s own package archive.

## Prerequisites

- The default layout is the source workspace containing the independent service checkouts, the stand-alone checkout at `samsar/`, and the sibling production checkout at `../samsar-production`. Set `SAMSAR_SCHEMA_WORKSPACE` to select a different root. The cross-service tests need the separate Mongoose installations the services use when deployed.
- The rolling tests use the stand-alone checkout as the second version by default. Set `SAMSAR_SCHEMA_PREVIOUS_ROOT` to an installed previous-release checkout to test a specific upgrade and rollback. The tests exchange historical-compatible `audio` workspaces and video sessions in both directions. Snapshot checks separately exercise current support for `create` workspaces.
- The integration tests start their own `mongod` on loopback with a temporary data directory and shut it down on completion. Set `SAMSAR_TEST_MONGOD` if the binary is outside `PATH`. The fixture supplies the database URI to the services. It requires permission to bind a local port.
- The image tests need a running Docker daemon and the service images built by the corresponding Compose project. To check one edition, run `node tests/schema-boundaries/images.mjs standalone` or `node tests/schema-boundaries/images.mjs production` from the processor source project. The runner accepts the existing `COMPOSE_PROJECT_NAME`, `IMAGE_REGISTRY`, and `IMAGE_TAG` settings. It uses local images and runs isolated Node processes without starting the application stack.

## Field supersets

Run the field tests from the source workspace using the processor's Node 24 toolchain and installed service dependencies. They run locally without Docker or a database server.

```sh
npm --prefix samsar_processor run test:schema-superset
```

The tests compare live declarations with a saved pre-migration inventory. For each database and collection, the shared schema must declare **every field ever recorded in that inventory, plus every field currently declared by any service**. This includes fields inside document arrays, nested objects, and standalone embedded schemas. Each service using the shared model must expose the complete set. A `Mixed` parent alone cannot satisfy a requirement for an explicitly declared child path. A separate BSON round trip covers status flags carried inside the historical `VideoSession.expressGenerationStatus` payload.

The suite verifies every public service entry point imports the shared package and preserves its original model, collection and exports. To inspect a specific model, run:

```sh
SAMSAR_SCHEMA_MODEL=VideoSession npm --prefix samsar_processor run test:schema-superset
```

The unfiltered command requires the full union for every model and writer. The behavioral and MongoDB suites also check BSON types, defaults, indexes and validation.

To test a single proposed implementation before switching its callers, set `SAMSAR_SCHEMA_MODEL` and `SAMSAR_SCHEMA_CANDIDATE`. The candidate is a service-relative import or package export with an optional `#exportName`. A model factory receives a fresh, disconnected Mongoose connection. For example, the existing processor workspace model can be checked directly:

```sh
SAMSAR_SCHEMA_MODEL=AssistantWorkspace SAMSAR_SCHEMA_CANDIDATE=./src/schema/AssistantWorkspace.js \
  npm --prefix samsar_processor run test:schema-superset
```

Normal tests only read the inventory. To propose additions to it, run `node samsar_processor/tests/schema-boundaries/superset-baseline.mjs --write` from the full source workspace and review the field diff. The generator refuses to remove a saved field. The private License inventory follows the existing stand-alone source exclusion.
