"""Observe the installed Ming process, never its prompts, output, or contents."""
import os
import pathlib
import re
import subprocess

STATE_RENDERING = "rendering"
STATE_IDLE = "idle"
STATE_UNKNOWN = "unknown"

def classify_ming_processes(processes, python_path, model_path):
    """Recognize the exact installed Ming CLI currently executing."""
    executable = os.fspath(python_path)
    model = os.fspath(model_path)
    executables = {executable, os.path.realpath(executable)}
    module = re.compile(r"(?:^|\s)-m\s+scripts\.ming_image\.run(?:\s|$)")
    model_arg = re.compile(r"(?:^|\s)--model\s+" + re.escape(model) + r"(?:\s|$)")
    for row in processes.splitlines():
        parts = row.strip().split(None, 1)
        if len(parts) != 2:
            continue
        state, command = parts
        # Sleeping/Metal-waiting processes are still active; suspended and
        # exited/zombie processes are not executing the image operation.
        if state[0] in "TZX":
            continue
        if not any(command.startswith(path + " ") for path in executables):
            continue
        if module.search(command) and model_arg.search(command):
            return STATE_RENDERING
    return STATE_IDLE

def ming_status(renderer_root):
    """Return only a three-state activity value; never emit process arguments."""
    root = pathlib.Path(renderer_root)
    python = root / ".venv/bin/python"
    model = root / "ming"
    if not python.is_file() or not model.is_dir():
        return STATE_UNKNOWN
    try:
        result = subprocess.run(
            ["/bin/ps", "-axww", "-o", "stat=,command="],
            capture_output=True, text=True, check=True, timeout=2,
        )
        return classify_ming_processes(result.stdout, python, model)
    except (OSError, subprocess.SubprocessError, UnicodeError):
        return STATE_UNKNOWN
