#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
umask 077
python3 feature_relay.py &
relay=$!
cleanup(){ kill "$relay" 2>/dev/null || true;wait "$relay" 2>/dev/null || true; }
trap cleanup EXIT TERM INT
python3 viewer.py
