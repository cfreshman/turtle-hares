# Shipping a change to the turtle-hares phone app

Cyrus uses an iPhone 15 Pro. The paired app reported 393 × 793 CSS pixels at 3× in portrait. This is the primary test viewport. The complete 393 × 852 display, including the extra top area, is available with `--full-display`. Run `node tests/meter-browser.mjs --webkit --iphone15pro --history --screens` and the same check with `--live` for the published app. For a different measured viewport, use that current measurement. A photo attachment may be scaled down to 2,304 pixels. Use the paired app’s dimensions and inspect the rendered result before reporting it.

This is the existing [hub.example.invalid](https://hub.example.invalid/) Site. Cyrus has asked for requested changes to this app to be tested and published. Respect a request for draft or local work. Keep the existing audience, domain, pairing, D1 and R2 bindings. Do not modify the personal website or its repository.

## Work from this checkout

Use `C:\dev\turtle-hares`. The hosted source checkout is `messages\site`. Confirm its project ID in `.openai\hosting.json`. It must be `appgprj_6b25f135ebfc8191b096cca6dfc9d3e8`. Review the existing diff and any active releases. Use the installed Sites skill and its current plugin root. Preserve other work. The phone UI is in `shell.html`, `public/app.mjs` and `public/app.css`. Change the service worker source in `worker/push-entry.js`. The desktop listener is separate in `messages/desktop.mjs`.

## Check, release and verify

1. Use the Sites workflow for the existing Site with that same project ID. Keep credentials in the Sites tools and the helper’s hidden stdin. Do not output credentials or store them in project files. Never create a second Site for an update.
2. Add focused regression coverage. From the project root run `node messages/release.mjs prepare "<plugin-root>/scripts/build-site.mjs"` with the installed Sites plugin root. The script increments the app and cache versions together, rebuilds the real service worker, runs isolated mobile Chromium, composer, dictation, audio and routing checks, then builds the Site. Rerunning before packaging reuses the same version. Run additional relevant tests for your change. Failure means fix it and rerun.
3. Follow the Sites skill's source helper from `messages\site`. Use a fresh absolute archive path inside the project’s `work` folder. Supply the prior source result when available. With a successful unchanged build use an empty commands array. Save and deploy the returned commit and archive to this existing Site. Follow pending, building or publishing results to a terminal state.
4. Back at the project root, run `node messages/release.mjs verify`. It compares the served release, JavaScript, CSS and service worker with the local files, on the Sites origin and custom hostname. If the host resolver still points at the former personal-site redirect, a second check uses the public DNS answer for the same HTTPS hostname. Report a local resolver discrepancy separately. Verify the changed behavior too.
5. Give Cyrus a short outcome, the actual checks, and whether it is live. If the installation has an update prompt, Reload picks up the new UI without pairing again. Keep working through failures. If blocked, say precisely what is live and what still needs attention, and bring in Astra when appropriate.

A desktop-only change needs the affected desktop tests and, for server changes, a safe restart while the queue and engine are idle. Recheck `node controller.cjs phone_status`. Changes to this controller alone require no Sites deployment.
