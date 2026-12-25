"""Local launchd guard; configured command stays in the host-local plist."""
import os, sys, pathlib
from host_lifecycle import wait_before_model

def main():
    if len(sys.argv) < 4 or not pathlib.Path(sys.argv[2]).is_absolute():
        raise ValueError("Expected a local state file and configured executable")
    wait_before_model(sys.argv[1])
    # Arguments are fixed by the existing local LaunchAgent, never network input.
    os.execv(sys.argv[2], sys.argv[2:])

if __name__ == "__main__":
    main()
