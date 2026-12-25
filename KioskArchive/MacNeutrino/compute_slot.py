"""The exact same macOS flock as the Kiosk-3D producer, no extra service."""
import fcntl

def try_slot(path):
    slot = path.open('a+')
    try:
        fcntl.flock(slot, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return slot
    except BlockingIOError:
        slot.close()
        return None
    except BaseException:
        slot.close()
        raise

def wait_slot(path, cancelled, accepting, delay=0.25):
    while not cancelled.is_set() and accepting():
        slot = try_slot(path)
        if slot is not None:
            if cancelled.is_set() or not accepting():
                slot.close()
                break
            return slot
        cancelled.wait(delay)
    raise InterruptedError('Closed')
