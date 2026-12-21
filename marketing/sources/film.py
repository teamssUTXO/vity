"""Motion design 1920 × 1080. Lancer depuis la racine du dépôt."""
import sys, subprocess, math, time
from functools import lru_cache
from pathlib import Path
from math import sin,cos,pi
from contextlib import contextmanager
import numpy as np
from PIL import Image
ROOT=Path(__file__).resolve().parents[2]
TMP=ROOT/'test-results'
OUT=ROOT/'marketing'
sys.path.insert(0,str(TMP/'video-deps'))
import skia as s, qrcode
from fontTools.ttLib import TTFont
W,H,FPS=1920,1080,30
C=s.Surface(W,H)
c=C.getCanvas()
R=s.Rect.MakeXYWH
ink='101017'; white='ffffff'; violet='5543ea'; lilac='b9adff'; green='128445'; gray='60606a'; line='e5e5ea'
faces={}
for weight in [400,500,600,700]:
    ft=TTFont(ROOT/f'node_modules/@fontsource/outfit/files/outfit-latin-{weight}-normal.woff2')
    ft.flavor=None
    dest=TMP/f'outfit{weight}.ttf'
    if not dest.exists():ft.save(dest)
    faces[weight]=s.Typeface.MakeFromFile(str(dest))
faces[0]=s.Typeface.MakeFromFile('C:/Windows/Fonts/georgiai.ttf')
faces[1]=s.Typeface.MakeFromFile('C:/Windows/Fonts/consola.ttf')
def clamp(x):return min(1,max(0,x))
def go(a,d=.7):return clamp((t-a)/d)
def ease(x):return x*x*x*(10+x*(6*x-15))
def e(a,d=.7):return ease(go(a,d))
def out(a,d=.7):return 1-(1-go(a,d))**4
def bump(a,d=.6):return sin(pi*go(a,d))**2
def pop(a,d=.6):
    x=go(a,d)-1
    return 1+2.35*x**3+1.35*x*x
def lerp(a,b,p):return a+(b-a)*p
def color(col,alpha=1):return (round(255*clamp(alpha))<<24)|int(col,16)
def paint(col=ink,a=1,w=0):
    p=s.Paint(AntiAlias=True,Color=color(col,a))
    if w:
        p.setStrokeWidth(w);p.setStyle(s.Paint.kStroke_Style);p.setStrokeCap(s.Paint.kRound_Cap);p.setStrokeJoin(s.Paint.kRound_Join)
    return p
@contextmanager
def move(x=0,y=0,z=1,angle=0):
    c.save();c.translate(x,y);c.rotate(angle);c.scale(max(.0001,z),max(.0001,z))
    yield
    c.restore()
def clip(x,y,w,h,r=0):c.clipRRect(s.RRect.MakeRectXY(R(x,y,w,h),r,r),True)
def rect(x,y,w,h,r,col=ink,a=1,b=0):
    if w>0 and h>0:c.drawRoundRect(R(x,y,w,h),r,r,paint(col,a,b))
def grad(x,y,w,h,r,colors):
    p=paint()
    p.setShader(s.GradientShader.MakeLinear([(x,y),(x+w*.15,y+h)],[color(k) for k in colors]))
    c.drawRoundRect(R(x,y,w,h),r,r,p)
def dot(x,y,r,col=ink,a=1,b=0):
    if r>0:c.drawCircle(x,y,r,paint(col,a,b))
def stroke(x,y,u,v,col=ink,w=3,a=1):c.drawLine(x,y,u,v,paint(col,a,w))
def arc(x,y,r,start,degs,col,w=6,a=1):c.drawArc(R(x-r,y-r,2*r,2*r),start,degs,False,paint(col,a,w))
def shape(points,col=ink,a=1,b=0):
    p=s.Path();p.moveTo(*points[0])
    for pt in points[1:]:p.lineTo(*pt)
    if not b:p.close()
    c.drawPath(p,paint(col,a,b))
@lru_cache(28)
def shadow(w,h,r,amt):
    # Rasterize once at quarter scale, then reuse as the window moves.
    buf=s.Surface(math.ceil((w+200)/4),math.ceil((h+200)/4))
    cv=buf.getCanvas()
    cv.clear(0);cv.scale(.25,.25)
    for blur,dy,alpha in [(26,22,.135),(6,5,.075)]:
        brush=paint('241854',alpha*amt)
        brush.setMaskFilter(s.MaskFilter.MakeBlur(s.BlurStyle.kNormal_BlurStyle,blur))
        cv.drawRoundRect(R(100,100+dy,w,h),r,r,brush)
    return buf.makeImageSnapshot()
def shade(x,y,w,h,r,amt=1):
    im=shadow(w,h,r,amt)
    c.drawImageRect(im,R(x-100,y-100,im.width()*4,im.height()*4),linear)
def card(x,y,w,h,r=30,col=white,amt=1):
    shade(x,y,w,h,r,amt)
    rect(x,y,w,h,r,col)
    rect(x,y,w,h,r,white,.6,1.5)
@lru_cache(1200)
def layout(msg,size,wt,kern):
    f=s.Font(faces[wt],size)
    f.setSubpixel(True);f.setLinearMetrics(True);f.setHinting(s.FontHinting.kNone)
    widths=f.getWidths(f.textToGlyphs(msg))
    pos=[];x=0
    for ch,w in zip(msg,widths):
        pos.append(x);x+=w+size*kern
    return s.TextBlob.MakeFromPosTextH(msg,pos,0,f),x-size*kern
def txt(msg,x,y,size,wt=500,col=ink,align='c',a=1,k=None):
    if not msg or a<=0:return
    if k==None:k=-.034 if size>55 else -.012
    if wt in (0,1):k=0 if wt==1 else -.05
    blob,w=layout(msg,size,wt,k)
    c.drawTextBlob(blob,x-w*dict(l=0,c=.5,r=1)[align],y,paint(col,a))
def rise(msg,x,y,size,start,wt=600,col=ink,align='c',d=.78):
    p=out(start,d)
    with move():
        clip(-1000,y-size*1.1,4000,size*1.41)
        txt(msg,x,y+size*1.35*(1-p),size,wt,col,align,p)
def typed(msg,x,y,size,start,d,wt=500,col=ink):
    n=round(len(msg)*go(start,d))
    txt(msg[:n],x,y,size,wt,col,'l')
    if t<start+d+.7 and (n<len(msg) or sin(t*15)>0):
        dx=layout(msg[:n],size,wt,-.034 if size>55 else -.012)[1] if n else 0
        rect(x+dx+4,y-.77*size,4,size,2,violet)
linear=s.SamplingOptions(s.FilterMode.kLinear)
shots={k:s.Image.open(str(ROOT/f'docs/readme/fr/{k}.png')) for k in ['today','week','alert','note','mcp']}
def photo(name,src,x,y,w,h,r=0):
    with move():
        if r:clip(x,y,w,h,r)
        c.drawImageRect(shots[name],R(*src),R(x,y,w,h),linear)
def window(name,x,y,z):
    with move(x,y,z):
        shade(-640,-400,1280,800,16)
        photo(name,(72,72,1280,800),-640,-400,1280,800,16)
def logo(x,y,size,p=1,inv=False):
    a,b=(white,'0a0a0a') if inv else ('0a0a0a',white)
    with move(x,y,size/896):
        rect(-448,-448,896,896,208,a)
        rect(-240,-160,480*clamp(p*1.5),76,38,b)
        rect(-240,36,272*clamp(p*1.5-.5),76,38,b)
def brand(x,y,z=1,inv=False):
    with move(x,y,z):
        logo(0,0,66,1,inv)
        txt('vity',49,18,56,600,white if inv else ink,'l',k=-.042)
def tick(x,y,z,col=white,p=1):
    with move(x,y,z):
        shape([(-13,0),(-4,9),(14,-10)],col,p,4)
def cursor(x,y,z=1,at=0):
    if z<.01:return
    with move(x,y,z*(1-.18*bump(at-.08,.21)),-9):
        pts=[(0,0),(4,50),(15,39),(26,60),(36,55),(25,34),(42,32),(0,0)]
        shape(pts,white,1,7);shape(pts,ink)
        dot(0,0,go(at,.55)*60,violet,(1-go(at,.55))*.7,4)
def ring(x,y,r,start):
    for i in range(3):
        q=go(start+i*.19,1.65)
        dot(x,y,r*(.25+q),violet,(1-q)*.5 if q else 0,3)
def paper_bg(palette):
    y,x=np.mgrid[-.15:1.15:610j,-.15:1.15:1024j]
    cols=[[int(k[j:j+2],16) for j in [0,2,4]] for k in palette]
    a=np.zeros((*x.shape,3))
    for ch in range(3):
        a[:,:,ch]=cols[0][ch]
        for j,(xx,yy,sigma) in enumerate([(0,.1,.38),(.96,.93,.43),(.79,-.08,.32),(.03,.93,.32)]):
            a[:,:,ch]+=(cols[j+1][ch]-cols[0][ch])*np.exp(-((x-xx)**2+(y-yy)**2)/(sigma**2))
    arr=np.uint8(np.clip(a,0,255))
    rgb=np.asarray(Image.fromarray(arr).resize((2340,1320),Image.Resampling.BICUBIC)).astype('f')
    rgb+=np.random.default_rng(16).normal(0,1.75,(*rgb.shape[:2],1))
    return s.Image.fromarray(np.dstack((np.uint8(np.clip(rgb,0,255))[:,:,::-1],np.full(rgb.shape[:2],255,'uint8'))),s.ColorType.kBGRA_8888_ColorType,s.AlphaType.kOpaque_AlphaType)
backs=[paper_bg(p) for p in [
 ['f8f6ff','c2ceff','ffdbbc','f2d5ff','d4cfff'],
 ['100f18','292244','322457','12111c','141326'],
 ['f4fff8','c5efff','bcebd5','f8fbe7','d1e4ff'],
 ['efebff','b1a2fc','c0afff','f5ddff','cccaff']]]
def bg(i=0):c.drawImage(backs[i],round(-206+145*sin(t*.4)),round(-112+87*cos(t*.46)))
def dial(x,y,r,p,angle,light=False):
    col=white if light else ink
    for j in range(120):
        u=(j/60-.5)*pi+angle
        h=33 if j%5==0 else 14
        stroke(x+r*cos(u),y+r*sin(u),x+(r-h)*cos(u),y+(r-h)*sin(u),col,5 if j%5==0 else 2,p*(.43 if j%5==0 else .19))
def pill(msg,x,y,w,col=ink,fg=white):
    rect(x-w/2,y-36,w,72,36,col)
    txt(msg,x,y+11,34,500,fg)
@lru_cache(12)
def note_tile(msg,co):
    global c
    original=c
    buf=s.Surface(604,436)
    c=buf.getCanvas()
    c.clear(0)
    with move(302,218):
        shade(-207,-118,414,236,22,.8)
        grad(-207,-118,414,236,22,[white,co])
        rect(-207,-118,414,236,22,white,.85,2)
        rect(-172,-81,35,42,6,ink,.68,3)
        for i in range(2):stroke(-164,-65+i*9,-146+i*-5,-65+i*9,ink,2.4,.74)
        txt(msg,-172,26,41,500,ink,'l')
        rect(-172,56,235,8,4,ink,.1);rect(-172,76,151,8,4,ink,.1)
    c=original
    return buf.makeImageSnapshot()
def sheet(msg,x,y,rot,co,z=1):
    with move(x,y,z,rot):
        c.drawImage(note_tile(msg,co),-302,-218,linear)
def opening():
    bg()
    if t<4:
        scatter=e(3.35,.65)
        for i,(msg,x,y,rot,co) in enumerate([
            ('Idées de podcast',320,160,-13,'ffebba'),('Retours de la bêta',1630,205,15,'e2d9ff'),
            ('Voyage à Lisbonne',214,909,10,'d4f7ed'),('Page d’accueil',1488,890,-11,'dfdbff'),
            ('Tarifs',974,8,5,'ffd6c3'),('Courses',767,1080,5,'c1e9ff')]):
            k=1+scatter*1.9+.3*(1-out(i*.08,.85))
            sheet(msg,960+(x-960)*k+sin(t*1.5+i)*19,540+(y-540)*k+cos(t*1.8+i)*20,rot+sin(t*2+i)*3+scatter*30,co,.95)
        with move(960,540-1000*scatter,1+t*.012):
            rise('Combien d’idées',0,-32,145,-.31)
            rise('dorment dans vos notes ?',0,111,118,.37,0,violet)
    elif t<8:
        bg(1)
        p=e(7.23,.77)
        with move(960,540,1-.72*p):
            a=out(4,.94)
            r=470+300*(1-a)
            dial(0,0,r,a,.04*t+1-a,True)
            sweep=go(4,3.8)*360
            arc(0,0,r+18,-90,sweep,lilac,6)
            dot((r+18)*sin(sweep*pi/180),-(r+18)*cos(sweep*pi/180),12,lilac)
            rise('Et si vous leur',0,-109,102,4,500,white)
            rise('donniez',0,-4,102,4.23,500,white)
            rise('une heure ?',0,153,132,5,0,lilac)
        dot(960,540,1130*p,white)
    else:
        z=out(8,.74);q=e(8.76,.85);leave=e(11.45,.55)
        with move(960,540-55*q-900*leave,1+.018*(t-8)):
            ring(0,0,612,8)
            logo(-203*q,0,270*pop(8,.7),z)
            with move():
                clip(-49,-170,500*q,386)
                txt('vity',-420+390*q,84,290,600,ink,'l',k=-.057)
            rise('De la note au calendrier.',0,258,69,9.49,400)
def keys_scene():
    bg(1)
    for i in range(4):
        dot(960,575,435+i*119+sin(t*2)*16,lilac,.11-i*.02,2)
    rise('Affichez vity depuis n’importe quelle appli.',960,287,78,12,500,white)
    for i,(x,w,msg) in enumerate([(540,336,'Alt'),(1175,760,'Espace')]):
        start=13+i*.5
        a=out(12+i*.22);b=bump(start-.14,.39)
        with move(x,578+500*(1-a)+b*32-1000*e(15.47+i*.08,.45),.87+.13*a):
            rect(-w/2,-117,w,274-b*32,51,'847e9a')
            grad(-w/2,-117,w,245-b*19,51,[white,'d1cbeb' if b<.6 else 'b9a2ff'])
            rect(-w/2,-117,w,245-b*19,51,white,.78,3)
            txt(msg,0,35,100,500)
    txt('+',752,612,78,400,lilac,a=out(12.45)*(1-e(15.44,.4)))
    rise('Le raccourci par défaut sur Windows',960,882,43,13.6,400,lilac)
def note_scene():
    bg(0)
    end=e(22.75,1.05)
    if t<23.99:
        rise('Notez votre idée.',960,167,90,16,600)
        with move(960,260+830*(1-out(16,.64))-1150*end,1+.007*(t-16)):
            card(-645,-41,1290,870,35)
            txt('Lancement    /    Notes',-544,57,32,400,gray,'l')
            typed('Page d’accueil',-546,207,96,16.5,1.18,600)
            p=out(17.76)
            with move(-545,287+35*(1-p),p):
                rect(0,-35,223,66,14,line,1,2)
                dot(35,-2,13,violet,1,3)
                dot(35,-2,6,violet)
                txt('En cours',64,10,35,400,ink,'l')
                rect(239,-35,126,66,14,'f4f4f5')
                txt('#web',302,10,34,400,gray)
            rise('Objectif',-545,413,46,18,600,ink,'l')
            rise('Une page qui dit ce que fait l’app en cinq secondes.',-545,483,40,18.3,400,ink,'l')
            if t>19.65:
                for i,msg in enumerate(['Accroche, premier jet','Captures des trois vues principales','Section tarifs']):
                    y=575+i*77
                    a=out(19.65+i*.62)
                    rect(-543,y-31,34,34,5,gray,a,2)
                    if i==0:typed(msg,-486,y,40,20,1.24,400)
                    else:rise(msg,-486,y,40,20.77+i*.38,400,ink,'l')
                x=lerp(470,-525,e(21.22,.78))
                y=lerp(706,561,e(21.22,.78))
                cursor(x,y,out(21.2,.36)*(1-e(22.23,.42)),22)
                if t>=22:
                    rect(-543,544,34,34,4,ink)
                    tick(-526,561,.8)
                    stroke(-486,562,-486+369*out(22,.46),562,gray,3)
    if end:
        with move(960,540+1150*(1-end),end*.25+.75):
            window('note',0,0,1.19)
def calendar():
    bg(3)
    if t<32:
        rise('Glissez la note dans votre semaine.',960,163,82,24)
        with move(960,590+810*(1-out(24,.78)),1+go(24,8)*.026):
            card(-814,-328,1628,732,36)
            txt('Lancement',-749,-233,42,600,ink,'l')
            txt('Décembre',-169,-234,42,600,ink,'l')
            stroke(-295,-328,-295,404,line,2)
            for i,(name,co) in enumerate([('Page d’accueil',violet),('Retours de la bêta','008978'),('Idées de tarifs','ca7400')]):
                y=-121+i*109
                rect(-768,y-45,420,90,17,'f5f4ff' if not i else 'f8f8fa')
                dot(-733,y,9,co)
                txt(name,-706,y+11,34,500,ink,'l')
            for i,name in enumerate(['Mer.  16','Jeu.  17','Ven.  18']):
                txt(name,-7+i*315,-143,32,500,violet if i==2 else gray)
                stroke(-164+315*i,-101,-164+315*i,402,line,2)
            for i,h in enumerate(['09:00','10:00','11:00','12:00']):
                y=-80+i*130
                txt(h,-186,y+10,23,400,gray,'r')
                stroke(-164,y,777,y,line,2)
            def block(x,y,h,col,bar,title,label):
                rect(x+8,y,299,h,14,col)
                rect(x+8,y,8,h,4,bar)
                txt(title,x+32,y+40,30,500,ink,'l')
                if label:txt(label,x+32,y+80,26,400,bar,'l')
            block(-164,115,225,'f1f0fa','8c82dc','Accroche','10:30 – 12:30')
            block(151,-79,252,'fff7df','b76700','Brouillon','09:00 – 11:00')
            block(466,-79,61,'e6f4fe','3688c1','Appel d’équipe','')
            k=e(27.1,2.4)
            x=lerp(10,-540,e(25.12,1.87))+k*1152
            y=lerp(215,-124,e(25.12,1.87))+k*192-145*sin(pi*k)
            if 27<=t<29.5:
                rect(474,18,299,223,12,violet,.11*k)
                u=pop(27,.4)
                with move(x,y,u,-4*sin(k*pi)):
                    card(-192,-52,384,100,16,white)
                    dot(-157,-4,9,violet)
                    txt('Page d’accueil',-127,8,35,500,ink,'l')
            if t>=29.5:
                with move(623,128,pop(29.5,.4)):
                    block(-157,-110,223,'efedff',violet,'Accroche','09:45 – 11:30')
                    txt('Page d’accueil',-125,67,26,400,gray,'l')
            cursor(x+30*e(29.6),y+60*e(29.6),out(25.12)*(1-e(30,.6)),27 if t<29 else 29.5)
            if t>30:
                with move(-552,271,pop(30.12)):
                    dot(0,-21,39,green);tick(0,-21,1.4)
                    txt('Vendredi à 9 h 45',0,67,36,500)
    else:
        z=1.19+.23*(1-e(32,1))+.035*go(33,3)
        window('week',960-125*(1-e(32,1)),541,z)
        if t>=34:
            with move(960,970,pop(34,.6)):
                pill('Votre semaine en un coup d’œil.',0,0,578)
def start_scene():
    bg(0)
    a=out(36,.62)
    with move(960,540,.88+.12*a):
        card(-801,-454,1602,908,46)
        for i in range(-19,20):
            for j in range(-10,11):
                dot(i*40,j*40,1.6,ink,.19*clamp((abs(i)*.78+abs(j)-11)/7))
        ring(0,-240,262,36)
        with move(0,-240,pop(36,.55),20*sin((t-36)*30)*(1-out(36,1.8))):
            dot(0,0,57,ink)
            arc(0,-4,15,180,180,white,3)
            shape([(-15,-4),(-16,6),(-21,12),(21,12),(16,6),(15,-4)],white,1,3)
            arc(0,17,4,0,180,white,3)
        rise('C’est l’heure   ·   09:45 – 11:30',0,-116,39,36.16,400,gray)
        rise('Accroche',0,51,120,36.45)
        rise('Page d’accueil',0,127,40,36.77,400,gray)
        with move(0,250,out(37)):
            rect(-362,-56,344,112,25,ink)
            txt('Commencer',-191,13,39,500,white)
            rect(6,-56,367,112,25,line,1,3)
            txt('Dans 5 minutes',189,13,39,500)
        k=e(38.32,1.18)
        cursor(446-583*k,371-91*k,1.22*out(38.27),39.5)
def today():
    bg(2)
    if t<48:
        q=e(41.55,1.55)
        z=1.14+.62*q
        window('today',960-214*q,540+63*q,z)
        if q:
            with move(960-214*q,540+63*q,z):
                c.translate(-712,-472)
                rect(361,375,171,24,0,white)
                secs=1823+int(t-40)
                txt(f'{secs//60}:{secs%60:02}',369,390,14,500,green,'l')
                rect(418,381,112,7,3,'f3f4f4')
                rect(418,381,33+go(42,5)*4,7,3,green)
                k=e(46,1.5)
                cursor(899+243*k,554-174*k,.74*out(46,.6),47.5)
        if t>42:
            y=go(47.44,.55)*540
            rect(0,561+y,1920,603,0,'effbf5',out(42.4,.65))
            rise('Gardez le fil.',960,774+y,106,42.68,600)
            rise('vity compte le temps pour vous.',960,866+y,58,43.32,400,green)
    else:
        a=out(48,.78)
        dial(960,540,470,a,go(48,4)*.24)
        arc(960,540,470,-90,360*e(48,1.12),green,9)
        with move(960,396,pop(48,.62)):
            dot(0,0,103,green);tick(0,0,4)
        rise('Accroche',960,621,101,48.36)
        rise('terminée.',960,751,104,48.89,0,green)
def reminder():
    if t<56:
        bg(1)
        for i in range(3):
            with move(960,542,.91+i*.045,(i-1)*7+sin(t*1.6)*2):
                rect(-679,-284,1358,568,58,lilac,.3,2)
        rise('Et la facture',960,496,144,52,500,white)
        rise('à envoyer à Sam ?',960,673,143,52.58,0,lilac)
    else:
        bg()
        z=1.19+.095*out(56,1.4)
        with move(960,540,z):
            window('alert',0,0,1)
            ring(0,-110,250,56)
            q=e(58.25,1.25)
            cursor(335-401*q,270-151*q,.82*out(58.15),59.5)
        with move(960,932,pop(56.7)):
            pill('Les rappels importants passent en plein écran.',0,0,805)
def ai_scene():
    bg(3)
    if t<64:
        for i in range(3):
            u=(t-60)*.49+i*pi/3
            with move(960,372,1,25*sin(u)):
                c.drawOval(R(-472,-146,944,292),paint(violet,.22,2))
                dot(472*cos(u*3),146*sin(u*3),11,violet)
        logo(960,372,219*pop(60,.7),out(60))
        rise('Confiez le planning à votre IA.',960,742,99,60.3)
        rise('Connectez-la à vity avec MCP.',960,840,56,61.16,400,violet)
    elif t<72:
        with move(960,538,1+.012*(t-64)):
            card(-731,-411,1462,822,45)
            logo(-613,-310,74)
            txt('vity',-551,-286,62,600,ink,'l')
            dot(238,-310,10,green)
            txt('Claude connecté à l’instant',271,-300,30,400,gray,'l')
            stroke(-731,-231,731,-231,line,2)
            with move(100,-90,out(64,.5)):
                rect(-537,-91,1074,185,34,ink)
                typed('Trouve-moi deux heures jeudi pour avancer',-492,-10,47,64.5,1.51,400,white)
                if t>66:typed('le rapport, plutôt l’après-midi.',-492,51,47,66.02,1.03,400,white)
            if t<68.56:
                for i in range(3):dot(-603+40*i,117+sin(t*12-i)*9,11*out(67.27+i*.09,.3),violet)
            else:
                rise('Jeudi de 14 h à 16 h. J’ai ajouté la session à votre calendrier.',-624,125,43,68.56,400,ink,'l')
                with move(0,263,pop(69.35,.61)):
                    rect(-626,-84,1252,168,24,'eeedff')
                    rect(-626,-84,10,168,5,violet)
                    txt('Avancer le rapport',-574,-5,46,600,ink,'l')
                    txt('Jeudi   ·   14:00 – 16:00',-574,49,35,400,violet,'l')
                    dot(537,0,36,green);tick(537,0,1.35)
    else:
        z=1.19
        window('mcp',960,537,z)
        if t>=73.35:
            with move(960,945,pop(73.35,.55)):
                pill('Notes, sessions et rappels depuis votre IA.',0,0,746)
def privacy():
    bg(1)
    if t<80:
        with move(960,416,1+.055*sin(t*1.9)):
            for i in range(4):
                x=(t*.33+i*.25)%1
                dot(0,0,150+315*x,lilac,.3*(1-x),2)
            a=pop(76,.8)
            with move(0,0,a):
                rect(-234,-172,468,309,28,white,1,11)
                stroke(-282,177,282,177,white,13)
                logo(0,-17,139,out(76.4),True)
        rise('vity enregistre vos notes',960,801,94,76.4,500,white)
        rise('sur votre PC.',960,918,110,77,0,lilac)
    else:
        for i,(msg,start) in enumerate([('Sans compte.',80),('Sans pistage.',81.5)]):
            y=474+i*216
            rise(msg,567,y,153,start,500,white,'l')
            with move(425,y-56,pop(start+.28,.5)):
                dot(0,0,69,lilac)
                tick(0,0,2.4,ink)
def recap():
    bg()
    rise('Donnez du temps à vos idées.',960,184,100,84)
    k=out(84.18,.88)
    q=e(87.46,.54)
    with move(960,696+800*(1-k)+980*q,1+.022*(t-84)):
        for i,name in enumerate(['note','week','today']):
            side=[-1,1,0][i]
            a=e(84.78,.97)
            with move(488*a*side,72*abs(side),1,side*8*a):
                window(name,0,0,.91 if not side else .83)
url='https://github.com/teamssUTXO/vity/releases/latest'
qr=qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M,border=4,box_size=12)
qr.add_data(url);qr.make(fit=True)
qimg=s.Image.fromarray(np.asarray(qr.make_image().convert('RGBA')),s.ColorType.kBGRA_8888_ColorType,s.AlphaType.kOpaque_AlphaType)
def final_scene():
    bg()
    with move(231,291,pop(88,.7)):
        brand(0,0,2.8)
    rise('Téléchargez vity',138,570,114,88.36,600,ink,'l')
    rise('pour Windows.',138,706,118,88.75,0,violet,'l')
    with move(1449,539+920*(1-out(88.55,.76))):
        card(-276,-315,552,630,56)
        c.drawImageRect(qimg,R(-246,-273,492,492))
        txt('Scannez pour télécharger',0,247,36,500)
    with move(138,848+35*(1-out(89.28))):
        a=out(89.28)
        for i in range(4):rect(i%2*25,-36+i//2*25,22,22,1,ink,a)
        txt('Windows 10 et 11     /     Open source',75,3,41,400,ink,'l',a)
    txt('github.com/teamssUTXO/vity',1449,945,36,500,ink,a=out(89))
def cover():
    global t
    t=8
    bg()
    dial(1605,540,655,.64,.005)
    arc(1605,540,659,160,103,violet,9)
    with move(1720,540,1.14,-6):
        window('today',0,0,1)
    brand(201,236,2.7)
    txt('De la note',111,559,165,600,ink,'l')
    txt('au calendrier.',111,740,131,0,violet,'l')
    txt('Pour Windows 10 et 11',123,929,50,400,gray,'l')
    C.makeImageSnapshot().save(str(OUT/'miniature.png'),s.kPNG)
def render(sec):
    global t
    t=sec
    for end,fn in [(12,opening),(16,keys_scene),(24,note_scene),(36,calendar),(40,start_scene),(52,today),(60,reminder),(76,ai_scene),(84,privacy),(88,recap),(96,final_scene)]:
        if sec<end:
            fn();break
    return C.makeImageSnapshot()
def proof(times):
    sheet=Image.new('RGB',(480*4,270*math.ceil(len(times)/4)))
    for i,sec in enumerate(times):
        im=Image.fromarray(render(sec).toarray(colorType=s.ColorType.kRGBA_8888_ColorType))
        sheet.paste(im.resize((480,270),Image.Resampling.LANCZOS),(i%4*480,i//4*270))
    sheet.save(TMP/'planche.jpg',quality=94)
if __name__=='__main__':
    if sys.argv[1:]==['cover']:
        cover()
    elif len(sys.argv)>1:
        proof([float(k) for k in sys.argv[1:]])
    else:
        cmd=['ffmpeg','-hide_banner','-loglevel','error','-y','-f','rawvideo','-pix_fmt','bgra','-s','1920x1080','-r',str(FPS),'-i','-','-i',str(TMP/'mix.wav'),'-c:v','libx264','-preset','veryfast','-crf','15','-vf','scale=out_color_matrix=bt709:out_range=tv,format=yuv420p','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-c:a','aac','-b:a','256k','-movflags','+faststart','-metadata','title=vity — Une heure pour vos idées',str(OUT/'vity-fr.mp4')]
        proc=subprocess.Popen(cmd,stdin=subprocess.PIPE)
        start=time.time()
        for i in range(96*FPS):
            proc.stdin.write(render(i/FPS).tobytes())
            if i%(4*FPS)==0:print(i//FPS,'s',round(time.time()-start,1),'s elapsed',flush=True)
        proc.stdin.close()
        if proc.wait():sys.exit(1)
