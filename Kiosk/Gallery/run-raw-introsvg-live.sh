#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
if launchctl print "gui/$(id -u)/org.cyrus.kiosk" >/dev/null 2>&1; then
  printf 'Refusing challenger load while the kiosk producer is running.\n' >&2; exit 1
fi
loaded="$(/usr/local/bin/ollama ps | tail -n +2)"
if test -n "$loaded"; then
  printf 'Refusing challenger load while Ollama models are resident.\n' >&2; exit 1
fi
printf '%s\n' \
'6fb5c38732c8f013a33332813d95c7631398ddc484ce3771810161be266816f6  models/IntroSVG-Qwen2.5-VL-7B.Q6_K.gguf' \
'1abc85e2018877fd853122ae1584f68987c4be0a5a977909d2354dae167f0d1a  models/IntroSVG-Qwen2.5-VL-7B.mmproj-f16.gguf' | shasum -a 256 -c -
umask 077
test ! -e comparison-key
python3 -c 'import secrets,pathlib;pathlib.Path("comparison-key").write_text(secrets.token_urlsafe(32))'
/opt/homebrew/bin/llama-server --api-key-file comparison-key --model models/IntroSVG-Qwen2.5-VL-7B.Q6_K.gguf --mmproj models/IntroSVG-Qwen2.5-VL-7B.mmproj-f16.gguf --alias IntroSVG-Qwen2.5-VL-7B.Q6_K --host 127.0.0.1 --port 18766 --ctx-size 16384 --n-gpu-layers 99 --parallel 1 --no-webui > challenger-runner.log 2>&1 &
runner=$!
trap 'kill "$runner" 2>/dev/null || true; wait "$runner" 2>/dev/null || true; rm -f comparison-key' EXIT
for i in {1..60}; do
  kill -0 "$runner" 2>/dev/null || { printf 'Local runner exited during model load.\n'; exit 1; }
  if curl -fsS --max-time 2 http://127.0.0.1:18766/health >/dev/null 2>&1; then break; fi
  sleep 2
done
curl -fsS --max-time 2 http://127.0.0.1:18766/health >/dev/null
python3 raw-introsvg-live.py
