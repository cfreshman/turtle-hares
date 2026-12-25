"""Fixed, local macOS LaunchAgent lifecycle. No network or general command execution."""
import json, os, pathlib, plistlib, re, subprocess, tempfile, threading, time

STATES = {"pending", "draining", "hibernated", "resuming", "active", "offline", "error", "unsupported"}
LABELS = {"org.cyrus.neutrino-pi", "org.turtlehares.neutrino-server", "com.turtle-hares.nemotron-decoder"}

def check_mode(value):
    if not isinstance(value, dict) or type(value.get("enabled")) is not bool or type(value.get("version")) is not int or value["version"] < 0:
        raise ValueError("Invalid hibernate mode")
    return {"enabled": value["enabled"], "version": value["version"]}

def read_mode(path):
    path = pathlib.Path(path)
    try:
        value = json.loads(path.read_text())
    except FileNotFoundError:
        return None
    mode = check_mode(value)
    if type(value.get("restore")) is not bool:
        raise ValueError("Invalid saved hibernate state")
    wake_pending = value.get("wakePending", False)
    if type(wake_pending) is not bool:
        raise ValueError("Invalid saved wake state")
    return {**mode, "restore": value["restore"], "wakePending": wake_pending}

def persist(path, value):
    path = pathlib.Path(path)
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    fd, name = tempfile.mkstemp(prefix=path.name+".", dir=path.parent)
    try:
        with os.fdopen(fd, "w") as f:
            json.dump(value, f, separators=(",", ":"))
            f.flush()
            os.fsync(f.fileno())
        os.replace(name, path)
        if os.name != "nt":
            dfd = os.open(path.parent, os.O_RDONLY)
            try:
                os.fsync(dfd)
            finally:
                os.close(dfd)
    finally:
        if os.path.exists(name):
            os.unlink(name)

def wait_before_model(path, delay=1):
    """Before importing heavyweight runtime; a stopped management service cannot wake a model."""
    while True:
        mode = read_mode(path)
        if mode is None or not mode["enabled"]:
            return
        time.sleep(delay)

class LaunchAgent:
    def __init__(self, label, plist, ready):
        if label not in LABELS:
            raise ValueError("Unsupported local model service")
        self.label = label
        self.plist = pathlib.Path(plist).expanduser().resolve()
        agents = (pathlib.Path.home()/"Library/LaunchAgents").resolve()
        if self.plist.parent != agents or self.plist.name != label+".plist":
            raise ValueError("Unexpected launch agent path")
        with self.plist.open("rb") as f:
            if plistlib.load(f).get("Label") != label:
                raise ValueError("Launch agent identity mismatch")
        self.domain = "gui/"+str(os.getuid())
        self.target = self.domain+"/"+label
        self.ready = ready

    def _launchctl(self, *args):
        return subprocess.run(["/bin/launchctl", *args], capture_output=True, text=True, timeout=15, check=False)

    def disabled(self):
        r = self._launchctl("print-disabled", self.domain)
        if r.returncode:
            raise RuntimeError("Could not verify launchd configuration")
        m = re.search(r'"?'+re.escape(self.label)+r'"?\s*=>\s*(true|false|disabled|enabled)', r.stdout, re.M)
        return bool(m and m.group(1) in ("true", "disabled"))

    def status(self):
        r = self._launchctl("print", self.target)
        if r.returncode:
            # Distinguish the normal absent label from unavailable launchd.
            if "Could not find service" not in r.stderr and "Could not find service" not in r.stdout:
                raise RuntimeError("Could not verify launch agent")
            return False, None
        m = re.search(r"^\s*pid\s*=\s*(\d+)\s*$", r.stdout, re.M)
        return True, int(m.group(1)) if m else None

    def _checked(self, *args):
        if self._launchctl(*args).returncode:
            raise RuntimeError("LaunchAgent transition failed")

    def disable(self):
        if not self.disabled():
            self._checked("disable", self.target)

    def bootout(self):
        loaded, pid = self.status()
        if loaded:
            self._checked("bootout", self.target)
        return pid

    def exited(self, pid):
        if self.status()[0]:
            return False
        if pid is None:
            return True
        try:
            os.kill(pid, 0) # existence check, not a termination signal
        except ProcessLookupError:
            return True
        return False

    def wake(self):
        if self.disabled():
            self._checked("enable", self.target)
        if not self.status()[0]:
            self._checked("bootstrap", self.domain, str(self.plist))

    def ready_now(self):
        loaded, pid = self.status()
        try:
            return bool(loaded and pid and self.ready(pid))
        except Exception:
            return False

class ModelLifecycle:
    def __init__(self, path, service):
        self.path, self.service = pathlib.Path(path), service
        self.lock = threading.RLock()
        self.exiting_pid = None

    def desired(self):
        with self.lock:
            return read_mode(self.path)

    def accepting(self):
        mode = self.desired()
        return mode is None or (not mode["enabled"] and not mode["wakePending"])

    def apply(self, incoming=None, busy=False):
        """Persist revision before effects; stale revisions cannot reverse it."""
        with self.lock:
            previous = read_mode(self.path)
            if incoming is not None:
                mode = check_mode(incoming)
                if previous is not None and mode["version"] == previous["version"] and mode["enabled"] != previous["enabled"]:
                    raise ValueError("Conflicting same-version hibernate command")
                if previous is None or mode["version"] > previous["version"]:
                    # Preserve user's preexisting launchd disabled preference.
                    restore = previous["restore"] if previous and (previous["enabled"] or previous["wakePending"] or busy) else bool(self.service.status()[0] and not self.service.disabled())
                    wake_pending = bool(not mode["enabled"] and restore and previous and (previous["enabled"] or previous["wakePending"]))
                    previous = {**mode, "restore": restore, "wakePending": wake_pending}
                    persist(self.path, previous)
            if previous is None:
                return None
            out = {"version": previous["version"], "enabled": previous["enabled"]}
            if previous["enabled"]:
                if busy:
                    return {**out, "state": "draining"}
                self.service.disable()
                if self.service.status()[0]:
                    self.exiting_pid = self.service.bootout()
                if self.service.disabled() and self.service.exited(self.exiting_pid):
                    self.exiting_pid = None
                    return {**out, "state": "hibernated"}
                return {**out, "state": "draining"}
            if not previous["restore"]:
                # Never re-enable a service that the owner had already disabled.
                return {**out, "state": "unsupported", "detail": "Service was previously stopped or disabled"}
            if previous["wakePending"]:
                if busy:return {**out, "state": "resuming"}
                self.service.wake()
            if self.service.ready_now():
                if previous["wakePending"]:
                    previous["wakePending"] = False
                    persist(self.path, previous)
                return {**out, "state": "active"}
            return {**out, "state": "resuming" if previous["wakePending"] or self.service.status()[0] else "offline"}

def listener_ready(port):
    """Verify the exact configured process owns a TCP listener, without connecting or transcribing."""
    def probe(pid):
        r = subprocess.run(["/usr/sbin/lsof", "-nP", "-a", "-p", str(pid), "-iTCP:"+str(port), "-sTCP:LISTEN", "-t"],
            capture_output=True, text=True, timeout=5, check=False)
        return r.returncode == 0 and str(pid) in r.stdout.split()
    return probe
