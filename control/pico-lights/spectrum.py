#!/usr/bin/env python3
"""Synchronized six-light volume meter. No audio stored or played."""
import array,math,os,select,subprocess,sys,time,signal,fcntl,threading,re
from lights import request
from adaptive import AdaptiveVolumeMeter
N=1024; RATE=48000; CHANNELS=2; FRAME_BYTES=N*CHANNELS*2
# Fixed amplitude scale: 75% of a nominal half-scale RMS reaches full PWM.
# This is a single direct RMS meter, not a beat detector or normalizer.
FULL_BRIGHTNESS_RMS=.375
ATTACK=.010
RELEASE=.035
# Rain's verified Spotifyd soft mixer is Log(60.0). The MPRIS slider is
# the unmapped 0..1 control, not PCM gain. Reverse the actual attenuation,
# limiting boost to 36 dB so tiny numerical/noise signals stay bounded.
MAX_BOOST=64.
POLL_SEC=.5

def compensation(spotify=1.,hardware=1.,muted=False):
    if not all(math.isfinite(v) and v>=0 for v in (spotify,hardware)):
        return 1.
    if muted or spotify==0 or hardware==0:return 0.
    # PipeWire JBL monitor.channel-volumes=false: hardware gain is NOT
    # applied to captured PCM, so dividing by it would double-compensate.
    return min(MAX_BOOST,10**(3*(1-min(1.,spotify))))

def metadata(sink,run=subprocess.check_output):
    def read(args):
        return run(args,text=True,stderr=subprocess.DEVNULL,timeout=.6).strip()
    hardware=None;muted=None;spotify=None
    try:
        levels=re.findall(r"(\d+)%",read(["pactl","get-sink-volume",sink]))
        if levels:hardware=max(int(v) for v in levels)/100
        muted=read(["pactl","get-sink-mute",sink]).endswith("yes")
    except (OSError,subprocess.SubprocessError,ValueError):pass
    try:
        services=read(["busctl","--user","--no-legend","--no-pager","list"]).splitlines()
        player=next(line.split()[0] for line in services
                if line.split() and line.split()[0].startswith("org.mpris.MediaPlayer2.spotifyd"))
        result=read(["busctl","--user","get-property",player,"/org/mpris/MediaPlayer2","org.mpris.MediaPlayer2.Player","Volume"]).split()
        if len(result)==2 and result[0]=="d":
            scalar=float(result[1])
            if math.isfinite(scalar) and 0<=scalar<=1:spotify=scalar
    except (StopIteration,OSError,subprocess.SubprocessError,ValueError):pass
    return spotify,hardware,muted

class CachedVolume:
    def __init__(self,sink):
        self.sink=sink;self.gain=1.;self.stop=threading.Event()
        self.timestamps=[0.]*3;self.values=[1.,1.,False]
        self.worker=threading.Thread(target=self.loop,daemon=True)
    def loop(self):
        while not self.stop.is_set():
            now=time.monotonic()
            for i,v in enumerate(metadata(self.sink)):
                if v is not None:self.timestamps[i]=now;self.values[i]=v
                elif now-self.timestamps[i]>3:self.values[i]=(1.,1.,False)[i]
            self.gain=compensation(*self.values)
            if self.stop.wait(POLL_SEC):return


def pcm_rms(samples):
    if not samples:return 0.
    # Both stereo channels contribute to RMS independently, without
    # cancelling opposite-polarity signals in a mono downmix.
    return math.sqrt(sum(x*x for x in samples)/len(samples))/32768

class VolumeMeter:
    def __init__(self):
        self.level=0.
    def update(self, rms, dt=N/RATE, gain=1.):
        if not math.isfinite(rms) or rms<0 or not .001<=dt<=.5:
            raise ValueError("invalid RMS frame")
        if gain==0:
            self.level=0.;return [0]*6
        target=min(1.,rms*gain/FULL_BRIGHTNESS_RMS)
        tau=ATTACK if target>self.level else RELEASE
        self.level+=(target-self.level)*(1-math.exp(-dt/tau))
        return [max(0,min(100,round(100*self.level)))]*6

# Spectral centroid mode: continuous 0-5 location; direct volume remains opt-out.
# The geometric power-weighted centroid gives equal travel for equal
# musical intervals. It describes perceived spectral brightness, not pitch.
LOW_HZ=80.
HIGH_HZ=6000.
POSITION_TAU=.065
ACCENT_WIDTH=1.15

def log_centroid(spectrum):
    low,span=math.log(LOW_HZ),math.log(HIGH_HZ/LOW_HZ)
    total=energy=0.
    for hz,power in spectrum:
        if not 40<=hz<=14000 or not math.isfinite(power) or power<=0:continue
        total+=power*math.log(hz);energy+=power
    if energy<=1e-12:return None
    return max(0.,min(5.,5*(total/energy-low)/span))

# Lazy tables: ordinary RMS mode does not incur FFT setup or cost.
class StereoSpectrum:
    def __init__(self):
        bits=N.bit_length()-1
        self.order=[int(format(i,"0%db"%bits)[::-1],2) for i in range(N)]
        self.window=[.5-.5*math.cos(2*math.pi*i/(N-1)) for i in range(N)]
        self.stages=[]
        m=2
        while m<=N:
            self.stages.append((m,[complex(math.cos(-2*math.pi*j/m),math.sin(-2*math.pi*j/m)) for j in range(m//2)]))
            m*=2
    def power(self,samples,channel):
        a=[complex(samples[2*i+channel]*self.window[i]/32768) for i in self.order]
        for m,tw in self.stages:
            half=m//2
            for start in range(0,N,m):
                for j,w in enumerate(tw):
                    k=start+j;u=a[k];v=a[k+half]*w
                    a[k]=u+v;a[k+half]=u-v
        return [v.real*v.real+v.imag*v.imag for v in a[:N//2+1]]
    def centroid(self,samples):
        # No stereo cancellation; both channels' spectral powers are added.
        left,right=self.power(samples,0),self.power(samples,1)
        return log_centroid((k*RATE/N,a+b) for k,(a,b) in enumerate(zip(left,right)))

def brightness_field(mean,position):
    if not 0<=mean<=100 or not 0<=position<=5:raise ValueError("invalid field")
    # A broad Gaussian blends neighboring lamps. Subtract the spatial mean
    # so centroid position cannot change the total light budget.
    weights=[math.exp(-.5*((i-position)/ACCENT_WIDTH)**2) for i in range(6)]
    average=sum(weights)/6
    delta=[weight-average for weight in weights]
    depth=min(mean*.75/max(1e-9,-min(delta)),(100-mean)/max(1e-9,max(delta)))
    raw=[max(0.,min(100.,mean+depth*d)) for d in delta]
    # Largest remainders preserve the exact sum after integer PWM rounding.
    result=[math.floor(x) for x in raw]
    remainder=6*mean-sum(result)
    for i in sorted(range(6),key=lambda i:raw[i]-result[i],reverse=True)[:remainder]:
        result[i]+=1
    return result

class CentroidField:
    def __init__(self):
        self.position=None
    def update(self,mean,position,dt=N/RATE):
        if mean<=0:return [0]*6
        if position is not None:
            if self.position is None:self.position=position
            else:self.position+=(position-self.position)*(1-math.exp(-dt/POSITION_TAU))
        if self.position is None:return [mean]*6
        return brightness_field(mean,self.position)

def test_centroid():
    assert log_centroid([]) is None
    assert log_centroid([(80,1)])==0
    assert log_centroid([(6000,1)])==5
    assert abs(log_centroid([(80,1),(6000,1)])-2.5)<1e-9
    assert abs(log_centroid([(80,100),(6000,100)])-2.5)<1e-9
    for mean in (0,1,25,50,75,99,100):
        for i in range(51):
            values=brightness_field(mean,i/10)
            assert sum(values)==6*mean and all(0<=v<=100 for v in values),values
    assert brightness_field(50,0).index(max(brightness_field(50,0)))==0
    assert brightness_field(50,5).index(max(brightness_field(50,5)))==5
    overlap=brightness_field(50,2.5)
    assert overlap[2]==overlap[3] and overlap[2]>overlap[0],overlap
    f=CentroidField();f.update(50,0);f.update(50,5)
    assert 0<f.position<5
    for _ in range(30):f.update(50,5)
    assert f.position>4.99
    assert f.update(0,0)==[0]*6
    print("Centroid fixtures passed: geometric power center, volume independence, continuous overlap, exact total brightness, position smoothing")

def test():
    # Scalar and constant-number fixtures only; no audio playback or storage.
    assert pcm_rms([0]*8)==0
    assert pcm_rms([8192,-8192]*4)==.25
    meter=VolumeMeter()
    assert meter.update(0)==[0]*6
    first=meter.update(.1875)
    assert 40<=first[0]<=50 and len(set(first))==1,first
    for _ in range(12):half=meter.update(.1875)
    assert half==[50]*6
    for _ in range(80):stable=meter.update(.1875)
    assert stable==half
    for _ in range(10):full=meter.update(.375)
    assert full==[100]*6
    assert meter.update(0)[0]<60
    for _ in range(15):silent=meter.update(0)
    assert silent==[0]*6
    assert compensation(1.,1.)==1.
    assert compensation(1.,.4)==1.
    assert compensation(.42,1.)==compensation(.42,.4)
    assert 54<compensation(.42,1.)<56
    assert compensation(.001,1.)==MAX_BOOST
    assert compensation(0,1.)==compensation(1,0)==compensation(1,1,True)==0
    adjusted=VolumeMeter()
    level=.1875/compensation(.42,.75)
    for _ in range(18):lit=adjusted.update(level,gain=compensation(.42,.75))
    assert lit==[50]*6 and adjusted.update(level,gain=0)==[0]*6
    def mock(args,**kwargs):
        if args[0]=="pactl":return "Volume: 65536 / 75%" if args[1]=="get-sink-volume" else "Mute: no"
        if args[-1]=="list":return "org.mpris.MediaPlayer2.spotifyd.instance123 123 spotifyd"
        return "d 0.42"
    assert metadata("fixture",mock)==(.42,.75,False)
    print("Fixed linear RMS fixtures passed: zero, stereo energy, immediate response, half/full brightness, stable level, release")

def run(seconds,centroid=False):
    if seconds is not None and not 1<=seconds<=600:raise ValueError("timed mode limited to 1-600 seconds")
    sink=subprocess.check_output(["pactl","get-default-sink"],text=True).strip()
    source=sink+".monitor"
    rows=subprocess.check_output(["pactl","list","short","sources"],text=True).splitlines()
    if not any(len(row.split())>1 and row.split()[1]==source for row in rows):raise RuntimeError("speaker monitor unavailable")
    initial_state=request("status")
    initial=initial_state.get("manual",initial_state["brightness"])
    meter=subprocess.Popen(["parec","--device="+source,"--rate=48000","--channels=2","--format=s16le","--raw","--latency-msec=25"],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
    cached=CachedVolume(sink);cached.worker.start()
    volume=AdaptiveVolumeMeter() if centroid else VolumeMeter();field=CentroidField() if centroid else None
    spectrum=StereoSpectrum() if centroid else None
    frame=bytearray();sent=0;high=[0]*6
    deadline=time.monotonic()+seconds if seconds is not None else None
    try:
        while deadline is None or time.monotonic()<deadline:
            wait=.5 if deadline is None else min(.5,max(0,deadline-time.monotonic()))
            if not select.select([meter.stdout],[],[],wait)[0]:continue
            data=os.read(meter.stdout.fileno(),FRAME_BYTES*8)
            if not data:raise RuntimeError("speaker meter stopped")
            frame+=data
            if len(frame)<FRAME_BYTES:continue
            # If serial writes briefly lag, use the newest complete frame
            # instead of accumulating increasingly stale LED updates.
            consumed=len(frame)//FRAME_BYTES*FRAME_BYTES
            samples=array.array("h");samples.frombytes(frame[consumed-FRAME_BYTES:consumed])
            del frame[:consumed]
            values=volume.update(pcm_rms(samples),gain=cached.gain)
            if field is not None and values[0]>0:
                values=field.update(values[0],spectrum.centroid(samples))
            del samples
            high=[max(a,b) for a,b in zip(high,values)]
            request("live",values);sent+=1
        print({"frames":sent,"peak_percent":high},flush=True)
    finally:
        cached.stop.set()
        meter.terminate()
        try:meter.wait(timeout=2)
        except subprocess.TimeoutExpired:meter.kill();meter.wait()
        print("restored",request("live",initial),flush=True)
if __name__=="__main__":
    if sys.argv[1:]==["test"]:test();test_centroid()
    elif len(sys.argv)==2 or (len(sys.argv)==3 and sys.argv[2] in ("--centroid","--volume")):
        def stopped(signum,frame): raise KeyboardInterrupt()
        signal.signal(signal.SIGTERM,stopped)
        with open(os.path.expanduser("~/.pico-lights-spectrum.lock"),"a") as lock:
            fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
            try:run(None if sys.argv[1]=="--persistent" else int(sys.argv[1]),centroid=not (len(sys.argv)==3 and sys.argv[2]=="--volume"))
            except KeyboardInterrupt:pass
    else:raise SystemExit("Usage: spectrum.py test | SECONDS [--centroid|--volume] | --persistent [--centroid|--volume]")

