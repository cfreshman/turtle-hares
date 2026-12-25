# Turtle Hares hub and Companion source

The active source checkout is one root repository. Companion authoring files are in
messages/site, including public UI modules, worker modules and SQLite migrations.
The current Node relay implementation lives in hub. Do not edit a generated
deployment bundle or create a second nested Git checkout.

## Local installation inputs (never commit)

- Copy messages/site/deployment.example.json to deployment.local.json and set
  the deployment's exact HTTPS origin, existing allowed legacy origins if needed,
  owner display name, optional Webcast handle, avatar path and Library plan ID.
  Browser-visible profile values are generated into an ignored public JS asset;
  do not put tokens, private keys or other secrets in those values.
- Existing messages/site/worker/desktop.json is the paired installation
  descriptor. Preserve it from the authorized installation. Its example is only
  a schema template; do not use invented pairing credentials.
- Preserve the current signed public/turtle-hares-worker.mjs, its
  public/receiver.json signature manifest and public/connector.sha256.
  These are generated local release artifacts, not authored Git sources.
- .openai/hosting.json is only needed for the optional legacy Sites tooling;
  current hub builds do not require it.

Use the existing receiver signing workflow (messages/release.mjs prepare) with
the installation's own key when the receiver source changes. Never rotate pairing
keys or change the legacy HKDF namespace simply because a deployment hostname
changes.

## Prepare and build

Install the pinned dependencies in messages/site using its package lock.
Prepare the version/signing artifacts through the normal release workflow.
Then run the build from the root:

    node hub/build.mjs

This writes an ignored, new hub/dist/<version> private deployment directory.
It bundles the current authored worker/chat.js, rebuilds the service worker
from worker/push-entry.js, copies public source/assets and SQL migrations, and
checks the signed receiver's actual file bytes against its installed manifest.
The installation pairing descriptor and configuration are only copied into the
private deployment output. The build never uploads, restarts, or changes live
services. It refuses to overwrite an existing output directory.

On the deployment host use the existing dedicated state directory and ordinary
operator-approved release process; persistent SQLite/bucket data stays outside
the checkout. Do not upload an incomplete or mismatched receiver artifact.
A source-layout migration itself does not change the deployed receiver.

The root release helper's phone-diff check is scoped to messages/site; unrelated
root changes cannot silently bump Companion. Generated ignored receiver manifests
are read from the current verified local installation, not Git history.
A source/configuration refactor recovered at the same version is not yet a
deployment: use prepare --next before publishing changed assets.
