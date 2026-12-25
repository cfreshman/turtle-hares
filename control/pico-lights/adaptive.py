"""Adaptive music-reactive brightness, ported from Station visualTargets/envelope.
Only centroid visualization uses this; absolute volume mode is unchanged.
"""
import math

ATTACK=.014
RELEASE=.075
PEAK_MEMORY=5.
PCM_STEP=1/32768

class AdaptiveVolumeMeter:
    def __init__(self):
        self.level=0.
        self.reference=.001

    def update(self,rms,dt=1024/48000,gain=1.):
        if not math.isfinite(rms) or rms<0 or not .001<=dt<=.5 or not math.isfinite(gain) or gain<0:
            raise ValueError("invalid adaptive RMS frame")
        if gain==0:
            self.level=0.
            self.reference=.001
            return [0]*6
        # The existing source compensation is applied to raw stereo RMS once.
        # No LED PWM feedback, volume control, or another FFT.
        magnitude=rms*gain if rms>PCM_STEP else 0.
        self.reference=max(.0005,magnitude*1.12,self.reference*math.exp(-dt/PEAK_MEMORY))
        relative=0. if magnitude<=.00005 else max(0.,min(1.,(magnitude/self.reference-.08)/.92))
        tau=ATTACK if relative>self.level else RELEASE
        self.level+=(relative-self.level)*(1-math.exp(-dt/tau))
        return [max(0,min(100,round(100*self.level)))]*6
