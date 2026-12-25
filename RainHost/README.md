# Rain host lifecycle

The existing owner-enrolled media client accepts only fixed Supertonic lifecycle generations. Keep the existing user services and enrollment. Set TH_RAIN_HUB_WS to your configured WebSocket endpoint; the runtime install uses the owner-local endpoint. The Supertonic worker keeps its private socket alive, parks only its owned model process, and loads/releases on a due authorized timer announcement. Playback, alarms and operating-system services are not stopped.
