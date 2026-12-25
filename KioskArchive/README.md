# Kiosk archive | Turtle Hares
Source-only snapshot of the running PC archive and current-preview service in work/dot-kiosk-archive. Generated art and notes are stored canonically on the PC archive drive, not in the repository. Generated outputs are immutable content-addressed objects with model provenance, semantic notes and a local 384-dimensional all-MiniLM-L6-v2 index. The current-preview record is separate and does not modify historical archive. This snapshot includes only source, dependency pins and tests; the enrolled TLS files, private keys, Python environment, weights, generated artifacts and logs are intentionally excluded.

The current runtime uses the existing enrolled service and main receiver lifecycle hook pointing at the work directory. Do not start this copy alongside that active listener. To promote this source snapshot later, configure enrolled credentials and local model environment in the established private runtime location, then update the launcher deliberately; no new permissions or network exposure needed. Archive validation and provenance checks should remain unchanged.

## Dedicated Kiosk 3D archive

Kiosk 3D uses the same enrolled, pinned PC archive listener with a dedicated archive namespace. The default is E:/turtle-hares/kiosk3d-archive, configurable with TH_KIOSK3D_ARCHIVE_ROOT. No generated artifacts or archives are stored in Git.

A completed producer run contains archive-manifest.json, sculpture.glb, source image ming.png (and any additional declared views), prompt.txt, factual caption.json and declared generator/reconstruction metadata. Every declared regular member must match its length and SHA-256; the immutable tar also has an exact receipt digest. No undeclared files, paths, symlinks, or partial runs are read as completed archive records. Archive reads operate on verified tar member ranges, not arbitrary extracted paths. Existing first-object and completed run UUID archives are supported.

From the PC repository, browse or retrieve explicitly:

    node KioskArchive/kiosk3d-archive-tool.mjs list
    node KioskArchive/kiosk3d-archive-tool.mjs list lantern
    node KioskArchive/kiosk3d-archive-tool.mjs read <completed-id>
    node KioskArchive/kiosk3d-archive-tool.mjs current
    node KioskArchive/kiosk3d-archive-tool.mjs semantic_search "nocturnal animal"
    node KioskArchive/kiosk3d-archive-tool.mjs semantic_index
    node KioskArchive/kiosk3d-archive-tool.mjs download <completed-id> sculpture.glb <new-output-path>
    node KioskArchive/kiosk3d-archive-tool.mjs download <completed-id> --bundle <new-tar-path>

These use the dedicated local catalogue and existing pinned offline MiniLM text embedding model. Newly committed archive descriptions are indexed asynchronously; sidecars live on the same E: archive drive, outside immutable tars. The same source supplies the Station current-model reader. An actual loaded TV acknowledgement reports the run ID and exact GLB SHA; if the newly displayed run has not arrived yet, its current identity is retained but the GLB stays unavailable. Never substitute the most recent archived object for the displayed one.

The existing pinned mTLS endpoint supports POST /kiosk3d_archive/<id> (completed tar receipt), GET /kiosk3d_archive (catalogue), GET /kiosk3d_archive/<id> (metadata), GET /kiosk3d_archive/<id>/file?name=<declared-member>, GET /kiosk3d_archive/<id>/download (original tar), and GET/POST /kiosk3d_archive/current (actual display acknowledgement). GET /kiosk3d_archive/semantic?query=...&limit=10 searches the local vectors; POST /kiosk3d_archive/semantic/index indexes existing records with an optional JSON limit. No separate listener or new connection is needed.
