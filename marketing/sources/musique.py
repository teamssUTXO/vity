"""Une heure pour vos idées · 48 mesures en 4/4 à 120 BPM."""
from pathlib import Path
import numpy as np
import subprocess as sp
OUT=Path(__file__).resolve().parents[1]
S=48000
T=96
N=T*S
rng=np.random.default_rng(42)
dry,room,fx=[np.zeros((N,2),'f') for _ in range(3)]
sin=lambda p: np.sin(2*np.pi*p)
hz=lambda m: 440*2**((m-69)/12)
clock=lambda sec: np.arange(round(sec*S))/S
def put(buf,at,x,amp,pan=0):
    i=round(at*S)
    if i>=N: return
    x=x[:N-i]*amp
    buf[i:i+len(x),0]+=x*np.sqrt(1-pan)
    buf[i:i+len(x),1]+=x*np.sqrt(1+pan)
def noise(t,k=1):
    a=rng.standard_normal(len(t))
    return np.diff(a,prepend=0)*.52 if k==1 else np.interp(t,t[::k],a[::k])
def env(t,atk,dec,rel):
    return np.minimum(t/atk,1)*np.exp(-dec*t)*np.minimum(1,(t[-1]-t)/rel)
def keys(at,m,amp,pan=0,d=1.8,bell=False):
    t=clock(d); p=t*hz(m)
    mod=(.29 if not bell else 1.45)*np.exp(-12*t)*sin(2.004*p)
    x=sin(p+mod*.159)+.27*sin(2.001*p)*np.exp(-5*t)+.07*sin(3.008*p)*np.exp(-2*t)
    x=(x+.42*sin(p*1.0016))*env(t,.005 if bell else .013,4.2 if bell else 1.75,.23)
    put(room,at,x,amp*rng.uniform(.91,1.04),pan)
def pad(at,ch,d):
    t=clock(d)
    for i,m in enumerate(ch):
        p=t*hz(m)
        for side in (-1,1):
            q=p*(1+side*.0025)+.023*sin(.63*t+i)
            x=sin(q)+.34*sin(2*q)+.14*sin(3*q)+.075*sin(4*q)
            put(room,at,x*env(t,.36,.25,.6),.016,side*.78)
def bass(at,m,d,a):
    t=clock(d)
    p=t*hz(m)+.08*(1-np.exp(-65*t))
    x=sin(p)+.38*sin(2*p)+.14*sin(3*p)*np.exp(-4*t)
    put(dry,at,np.tanh(1.35*x)*env(t,.012,.9,.08),a)
def kick(at,a):
    t=clock(.44)
    p=49*t+2.35*(1-np.exp(-40*t))+.29*(1-np.exp(-220*t))
    x=np.tanh(1.65*sin(p))*env(t,.001,8,.09)+.12*noise(t,3)*np.exp(-170*t)
    put(dry,at,x,a)
def clap(at,a):
    t=clock(.24)
    for i in range(3):
        n=noise(t,4)
        n=n-.76*np.roll(n,7)
        put(dry,at+i*.009,n*env(t,.001,[135,115,23][i],.04),a,[-.42,.42,0][i])
    put(dry,at,sin(183*t+.65*(1-np.exp(-60*t)))*env(t,.001,27,.02),a*1.2)
def hat(at,a,long=False,pan=0):
    t=clock(.24)
    n=noise(t)
    put(dry,at,(n+.15*sin(t*8114))*env(t,.002,19 if long else 65,.05),a,pan)
def swell(at,d,a):
    t=clock(d)
    n=noise(t,15)
    put(room,at-d,(n-np.roll(n,15))*np.sin(t/d*np.pi/2)**4*np.minimum(1,(d-t)*18),a*.42,.25)
# Amaj9, B6, C#m9, Emaj9/G#, then a turnaround
A=(33,[52,56,59,61,64]);B=(35,[54,59,63,64,68]);C=(37,[52,56,59,63,68])
E=(40,[51,56,59,64,66]);G=(32,[52,56,59,64,66]);F=(30,[52,57,61,64,68])
seq=[A,B,C,G,A,F,B,E]
hook=[
 [(0,76),(3,83),(6,80),(10,76),(14,73)],
 [(2,75),(6,71),(9,75),(12,78)],
 [(0,76),(3,83),(6,80),(10,75),(12,76)],
 [(2,71),(6,68),(12,71),(14,73)],
 [(0,76),(4,80),(7,83),(10,85),(14,83)],
 [(0,80),(3,76),(8,73),(11,76)],
 [(0,78),(5,75),(8,71),(11,75),(14,78)],
 [(0,76),(6,71),(10,68)]]
for bar in range(48):
    at=2*bar
    k=(bar-4)%8
    root,ch=seq[k]
    if bar<4: root,ch=[E,E,A,B][bar]
    if bar in [18,28,44,46]: root,ch=E
    if bar in (47,): continue
    peak=12<=bar<18 or 30<=bar<42
    beat=4<=bar<18 or 20<=bar<26 or 30<=bar<44
    if bar not in [0,18,28]:
        pad(at,ch,2.52 if bar!=46 else 3.9)
    for i,m in enumerate(ch):
        keys(at+i*.016,m,.037 if beat else .048,i*.25-.5,1.8 if bar!=46 else 3.7)
    if bar in [0,18,28,44]:
        for f,delay in [(659.25,0),(987.77,.32)]:
            t=clock(1.7)
            put(room,at+delay,sin(f*t)*np.minimum(1,t/.04)*np.exp(-4.8*np.maximum(0,t-.04)),.125)
    if beat:
        for j in ([0,4,8,12] if peak else [0,6,10] if k%2==0 else [0,5,8,14]):
            if bar in [17,25,43] and j>=10: continue
            kick(at+j*.125,.36 if j==0 else .30)
        for j in [4,12]:
            clap(at+j*.125+.009,.076 if peak else .052)
        for j in range(2,16,4):
            hat(at+j*.125,.057 if peak else .04,peak,.28*(-1)**(j//4))
            if peak or j==14:hat(at+(j+1)*.125+.015,.027,False,-.4)
        for j,m,d in [(0,root,.58),(6,root,.21),(9,root+12,.28),(12,root,.34),(15,root+7,.12)]:
            if bar in [17,25,43] and j>=9:continue
            bass(at+j*.125,m,d,.155 if m==root else .085)
        for j in (6,11):
            for i,m in enumerate(ch[1:4]):keys(at+j*.125+i*.01,m,.023,.34,.45)
    elif bar not in [0,18,28]:
        bass(at,root,1.75,.105)
    if peak or bar in [2,3,10,11,19,26,27,29,42,43]:
        for i,j in enumerate([0,2,4,6,8,10,12,14]):
            m=ch[[0,2,1,3,2,4,3,1][i]]+12
            keys(at+j*.125,m,.021 if peak else .028,.63*(-1)**i,.48,True)
    if bar in [1,5,7,9,11,*range(12,18),*range(20,26),*range(30,44),45,46]:
        for j,m in hook[k if bar!=46 else 7]:
            keys(at+j*.125,m-(12 if 20<=bar<26 or bar==45 else 0),.062 if peak else .052,.13,.84,True)
    if bar in [3,11,19,29,37]:
        for j in [0,1,2,3,3.5]:
            clap(at+1.5+j*.125,.022+.006*j)
for at in [4,8,16,24,32,36,40,48,56,60,64,72,76,84,88,92]:
    swell(at,1.4 if at in [8,24,36,60,88] else .49,.043)
# Crossed stereo echoes, early reflections and a diffuse tail.
mix=dry.copy()+room
for i in range(1,6):
    n=int(.375*S*i)
    mix[n:]+=room[:-n,::-1 if i%2 else 1]*(.245**i)
for i in range(64):
    d=rng.uniform(.022,1.6)
    n=int(S*d)
    mix[n:,i%2]+=room[:-n,(i//2)%2]*(.09*np.exp(-2.2*d))
# Soft mechanical clicks and a three-note resolution.
for at in [13,13.5,22,27,29.5,39.5,47.5,59.5,67.5]:
    t=clock(.095)
    put(fx,at,(noise(t,5)*.8+sin(t*880)*.4+sin(t*412))*env(t,.001,68,.008),.123)
for at in [16.5,20,64.5]:
    for j in range(15 if at!=64.5 else 30):
        t=clock(.034)
        put(fx,at+j*.083,(noise(t,4)+sin(t*rng.uniform(520,890)))*env(t,.001,128,.005),rng.uniform(.017,.041),rng.uniform(-.45,.45))
for j,m in enumerate([76,80,83]):
    t=clock(.82)
    put(fx,48+.115*j,sin(t*hz(m))*env(t,.008,6,.12),.10)
for name,data in [('Une-heure.wav',mix),('mix.wav',mix+fx)]:
    data=np.tanh(1.55*data)*.92
    data[-S:]*=np.linspace(1,0,S)[:,None]
    sp.run(['ffmpeg','-loglevel','error','-y','-f','f32le','-ar',str(S),'-ac','2','-i','-','-af','loudnorm=I=-15:LRA=8:TP=-1.5','-ar',str(S),'-c:a','pcm_s16le',str((OUT if name!='mix.wav' else OUT.parent/'test-results')/name)],input=data.astype('<f4').tobytes(),check=True)
