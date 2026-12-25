#!/usr/bin/env python3
"""Fixed USB client for six lights, not a general serial/REPL bridge."""
import fcntl,json,os,select,sys,termios,time,tty,uuid
PINS=[4,8,12,16,19,26]
DEVICE="/dev/serial/by-id/usb-MicroPython_Board_in_FS_mode_e6614c311b939331-if00"
def request(op,values=None):
    if op not in ("status","set","live"): raise ValueError("use status or set")
    if op in ("set","live") and (type(values) is not list or len(values)!=6 or any(type(v) is not int or not 0<=v<=100 for v in values)): raise ValueError("six brightness percentages required")
    rid=uuid.uuid4().hex
    payload={"id":rid,"op":op}
    if op in ("set","live"): payload["values"]=values
    with open(os.path.expanduser("~/.pico-lights-usb.lock"),"a") as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        fd=os.open(DEVICE,os.O_RDWR|os.O_NOCTTY|os.O_NONBLOCK);old=termios.tcgetattr(fd)
        try:
            tty.setraw(fd);termios.tcflush(fd,termios.TCIFLUSH)
            raw=(json.dumps(payload)+"\n").encode()
            if os.write(fd,raw)!=len(raw): raise OSError("short serial write")
            end=time.monotonic()+3;buf=b""
            while time.monotonic()<end:
                if not select.select([fd],[],[],max(0,end-time.monotonic()))[0]:break
                try: buf+=os.read(fd,4096)
                except BlockingIOError:continue
                if len(buf)>16000:raise OSError("unexpected serial output")
                while b"\n" in buf:
                    row,buf=buf.split(b"\n",1)
                    if not row.startswith(b"PICO_LIGHTS "):continue
                    result=json.loads(row[12:])
                    if result.get("id")!=rid:continue
                    if result.get("ok") is not True:raise OSError(result.get("error","light command failed"))
                    if result.get("pins")!=PINS or result.get("version")!=1:raise OSError("unexpected Pico firmware")
                    state=result.get("values")
                    if type(state) is not list or len(state)!=6 or any(type(v) is not int or not 0<=v<=100 for v in state):raise OSError("invalid returned brightness")
                    if op in ("set","live") and state!=values:raise OSError("brightness did not match")
                    return {"pins":PINS,"brightness":state}
            raise TimeoutError("Pico lights did not respond")
        finally:
            termios.tcsetattr(fd,termios.TCSANOW,old);os.close(fd)
if __name__=="__main__":
    args=sys.argv[1:]
    if args==["status"]:result=request("status")
    elif len(args)==7 and args[0]=="set":
        with open(os.path.expanduser("~/.pico-lights-spectrum.lock"),"a") as spectrum_lock:
            fcntl.flock(spectrum_lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
            result=request("set",[int(x) for x in args[1:]])
    else:raise SystemExit("Usage: lights.py status | set N N N N N N")
    print(json.dumps(result))
