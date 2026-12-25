# Windows backups for Mac outages

Windows remains the phone controller. It reads the paired relay's station list, verifies each encrypted identity and uses the relay's 60-second contact window. Busy stations and unreadable identity records do not trigger a switch. A disconnected relay cannot deliver a phone request. A PC outage still takes the controller offline.

## What to use

- When macold is offline, Supertonic 3 in Agents shows **Windows backup**. It uses the same ten stock voices. Stock voice notes and Dreaming narration also use this engine. Personal samples remain assigned to macold. A separate Lux CPU installation has been tested with synthetic audio. It never receives a personal sample automatically.
- When macbroke is offline, choose **DreamShaper 8** under Local models in Agents. Enter the description in Chat. Start with `16:9` or `9:16` for a wide or tall picture. The default is square. The PC sends the result as a photo in Chat. Ming and the Mac gallery remain Mac-specific. Windows uses a different model and its pictures can differ in fidelity and style.
- Dreaming can continue through the PC's Qwen 3.5 9B writer, DreamShaper 8 LCM and Supertonic 3. Each step checks its own Mac. The PC reuses the configured writer only when the same model is installed. A replacement image is encrypted with the paired channel while the job is open. On recovery, new work goes to the Mac. An active order keeps its original identity until it settles.
- Voice dictation already runs on the PC. Use the existing PC agents and local models when a Mac's native chat or files are unavailable. A specific Mac conversation, its OS and files on its disk cannot be replicated by switching inference engines.

## Check the PC

From the project root, run `node --input-type=module -e "import {windowsReady} from './control/windows-utilities.mjs'; console.log(await windowsReady())"` to check installation paths and the local Ollama catalog. Use `node tests/windows-standby.mjs --cpu` for a real stock voice and simulated station loss and return on a separate paired relay. The Dreaming test uses fixtures and checks sealed storage, resume, delivery and cleanup. No live station is disconnected and nothing is sent to the phone.

The engines use CPU. Stock speech uses the Python environment under `%LOCALAPPDATA%\OrbitLocal\backup\speech\env`, Supertonic 1.3.1 and local Supertone/supertonic-3 revision `3cadd1ee6394adea1bd021217a0e650ede09a323` under the sibling model directory. The writer uses the local Ollama tag `qwen3.5:9b-q4_K_M`. Images use `%LOCALAPPDATA%\OrbitLocal\dream\cpu\sd-cli.exe` and the existing DreamShaper8_LCM.safetensors weights in the dream directory. Keep the speech environment and weights on local disk. No new paid service is used.
