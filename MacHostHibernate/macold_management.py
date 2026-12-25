"""Small Macold Hibernate control on the existing pinned private mTLS identity."""
import hashlib, hmac, json, os, pathlib, socket, ssl
from host_lifecycle import LaunchAgent, ModelLifecycle, listener_ready

def main():
    tls_dir = pathlib.Path(os.environ["TH_MACOLD_TLS_DIR"]).expanduser()
    bind = os.environ["TH_MACOLD_ADDRESS"]
    owner = os.environ["TH_MACOLD_OWNER_PC_ADDRESS"]
    state = pathlib.Path(os.environ["TH_MACOLD_HIBERNATE_STATE"]).expanduser()
    label = "com.turtle-hares.nemotron-decoder"
    service = LaunchAgent(label, pathlib.Path.home()/"Library/LaunchAgents"/(label+".plist"), listener_ready(20163))
    lifecycle = ModelLifecycle(state, service)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.minimum_version = ssl.TLSVersion.TLSv1_3
    context.load_cert_chain(tls_dir/"macold-cert.pem", tls_dir/"macold-key.pem")
    context.load_verify_locations(cafile=str(tls_dir/"pc-cert.pem"))
    context.verify_mode = ssl.CERT_REQUIRED
    pin = hashlib.sha256(ssl.PEM_cert_to_DER_cert((tls_dir/"pc-cert.pem").read_text())).digest()
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.bind((bind, 20164))
        sock.listen(4)
        sock.settimeout(2)
        while True:
            # Restore durable state after login even before PC reconnects.
            try:
                lifecycle.apply()
            except Exception:
                pass
            try:
                conn, addr = sock.accept()
            except socket.timeout:
                continue
            with conn:
                if addr[0] != owner:
                    continue
                conn.settimeout(5)
                try:
                    with context.wrap_socket(conn, server_side=True) as stream:
                        peer = stream.getpeercert(binary_form=True)
                        if not peer or not hmac.compare_digest(hashlib.sha256(peer).digest(), pin):
                            continue
                        with stream.makefile("rwb") as f:
                            line = f.readline(1025)
                            if not line.endswith(b"\n") or len(line) > 1024:
                                continue
                            mode = json.loads(line)
                            if set(mode) != {"enabled", "version"}:
                                continue
                            try:
                                result = lifecycle.apply(mode)
                            except Exception:
                                saved = lifecycle.desired()
                                result = {"enabled":saved["enabled"],"version":saved["version"],"state":"error"} if saved else None
                            f.write((json.dumps(result, separators=(",", ":"))+"\n").encode())
                            f.flush()
                except (ValueError, OSError, ssl.SSLError, TypeError):
                    continue

if __name__ == "__main__":
    main()
