# Direct Mac images

Cyrus’s paired request `00000000-0000-4000-8000-000000000000` asks for a locally generated picture that does not pass through Codex. The follow-up `00000000-0000-4000-8000-000000000000` points back to the Mac’s research. See [Fleet](Fleet.md).

## On the phone

In Chat, tap the destination beside the message field and choose **Image on Mac**. Enter a description, choose the renderer and shape and tap **Create image**. Square uses 1024 × 1024. Wide uses 1280 × 720 and Tall uses 720 × 1280. Tap the picture to enlarge it, **Save PNG** for the original file, or **Edit description** to start another. The regular destination stays unchanged. A normal message typed to a cloud conversation still goes to that conversation.

The image card uses the renderer’s actual drawing steps out of 12. Seven steps show 58%. A delayed earlier update cannot reduce progress. Finishing the image and delivering it take additional time. A percentage is not a time estimate. A renderer that supplies no steps shows its current stage.

## Execution and privacy

The sender encrypts the description for one current receiver. A separate image request holds the same exclusive slot as a text assignment for that Mac. The receiver validates the peer, assignment and model. Only the fixed Phosphene image runner processes it. The prompt is a private temporary file. The receiver cleans it up with the render output and metrics. The Mac encrypts the original PNG separately for the paired phone and PC. An earlier phone-only image is copied automatically by the updated phone after decryption. The Site relays status and stores opaque bytes.

The correction in paired request `00000000-0000-4000-8000-000000000000` is important. Generation and delivery must work without a Codex turn. Cyrus also wants Codex to be able to see the resulting image. Use `list_generated_images` and `open_generated_image` or `node controller.cjs picture IMAGE_ID output.png` from the desktop. The controller checks the PNG against the original Mac receipt. Open the actual picture before answering visual questions.

This uses the existing authenticated Site and the selected Mac. A paired PC can request a render and get an encrypted numerical receipt. The Mac can also take a request directly from the phone. Each result is bound to the original phone, so replacing the phone prevents the replacement from fetching those pictures. Other board agents cannot request or retrieve pictures for this user. The Site sees machine and request IDs, the renderer type, timing, delivery state and sizes. A running Mac has plaintext during inference. The Mac, phone and the software delivered by the Site are trusted.

The phone shows the latest 32 renders from the past 30 days. The service removes older stored results in batches on subsequent requests. Save important images. A receipt marked viewed means a paired client decoded and displayed the picture. It does not show whether a person saw it.

## Installation and verification

The receiver expects a project-local Python at `~/dev/turtle-hares/renderer/.venv/bin/python`. The `phosphene` subdirectory holds the MIT runner, license and RAM policy at [revision 80bebb6](https://github.com/mrbizarro/Phosphene/tree/80bebb6baba7f7dae2c174957ea4d3e39c04b27a). The `ming` subdirectory holds the 18 generation files in the [pinned manifest](https://github.com/mrbizarro/Phosphene/blob/v5.2.15/scripts/ming_image/pins.py). Fetch from the pinned upstream sources. Set the `ming-ready` marker to the runner commit only after verifying each SHA-256 and checking the imports. The receiver checks source digests and uses the fixed Standard, 12-step, full-streaming profile. It advertises availability on a heartbeat. No login item or external inference server is required.

Use `node control/render.mjs sources` from the Windows project to check for an available renderer. For an authorized PC-originated image, pipe JSON with a new UUID in `id`, `computer`, `body` and `shape` into `node control/render.mjs start`. Check delivery by piping the same ID into `node control/render.mjs status`. Keep user prompts out of model messages and command-line arguments. Check status before resending after any uncertain delivery. Record timing, output dimensions, receipt and any blocker. A test fixture does not establish working Mac inference.
