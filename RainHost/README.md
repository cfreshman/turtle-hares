# Rain host lifecycle

The existing owner-enrolled media client accepts only fixed Supertonic lifecycle generations. Keep the existing user services and enrollment. Set TH_RAIN_HUB_WS to your configured WebSocket endpoint; the runtime install uses the owner-local endpoint. The Supertonic worker keeps its private socket alive, parks only its owned model process, and loads/releases on a due authorized timer announcement. Playback, alarms and operating-system services are not stopped.

Webcast uses a disposable Chromium profile. Install webcast_profile.py beside the local HLS listener and allocate the profile with 	emporary_webcast_profile() rather than a temporary directory on the session runtime filesystem. Normal stop closes the browser and cleans the temporary profile; a subsequent listener start removes abandoned marked profiles on disk after their owner and browser have exited. Existing playback is unaffected until the listener naturally restarts.
