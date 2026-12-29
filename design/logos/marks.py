"""The ten Orbit marks, in one 100 x 100 box centred on 0,0 (y up). Both the flat SVGs and the Blender scenes read from here."""
import math
from shapely.geometry import Polygon, Point, box
from shapely.ops import unary_union
def arc(r, a0, a1, n=96, cx=0, cy=0):
    return [(cx+r*math.cos(math.radians(a0+(a1-a0)*i/n)), cy+r*math.sin(math.radians(a0+(a1-a0)*i/n))) for i in range(n+1)]
BLUE,CORAL,NAVY,WHITE,MINT,SUN='#2456F5','#FF5A36','#101B4D','#FFFFFF','#3FE0B0','#FFC531'
# 1 planet
def ring3(t, rx=37, ry=9.5, rot=24):
    a=math.radians(t); x,y=rx*math.cos(a),ry*math.sin(a); r=math.radians(rot)
    return x*math.cos(r)-y*math.sin(r), x*math.sin(r)+y*math.cos(r)
# 3 crew
CREW8=[(27*math.cos(math.radians(45-45*i)),27*math.sin(math.radians(45-45*i)),9.2-0.82*i) for i in range(8)]
# 4 chat
def bubble():
    o=Point(0,1).buffer(32,quad_segs=64); tail=Polygon([(-29,-8),(-28.5,-31),(-6,-28)]).buffer(2.4,quad_segs=16)
    return unary_union([o,tail]).buffer(16,quad_segs=48).buffer(-16,quad_segs=48).difference(Point(0,1).buffer(20.5,quad_segs=64))
# 5 shop
def awning():
    roof=Point(0,0).buffer(33,quad_segs=96); out=[]
    w=12.8
    for i in range(5):
        a=-32+i*w; c=a+w/2
        s=unary_union([box(a,4,a+w,40), Point(c,4).buffer(w/2,quad_segs=48)])
        out.append(s.intersection(unary_union([roof,box(-33,-10,33,4)])))
    return out
# 6 tick
TICK=[(-12.5,2.5),(-2,-8.5),(28,25)]
# 7 voice
BARS=[]
for i in range(-3,4):
    x=i*9.6; h=math.sqrt(33**2-x**2); q=14.5**2-x**2
    BARS.append((x,h,math.sqrt(q) if q>0 else 0))
# 8 together: two people, one O
PAIR=[(arc(25.5,120,224),25.5,83.4),(arc(25.5,300,404),25.5,263.4)]
# 9 day and night
def crescent():
    return Point(0,0).buffer(32,quad_segs=128).difference(Point(9.5,8.5).buffer(24.5,quad_segs=128)).buffer(-2.1,quad_segs=32).buffer(2.1,quad_segs=32)
# 10 kolam
def kolam(t,a=20.5,b=11.5):
    return a*math.cos(t)-b*math.cos(5*t), a*math.sin(t)-b*math.sin(5*t)
KDOTS=[(15.2*math.cos(math.pi/2*i),15.2*math.sin(math.pi/2*i)) for i in range(4)]
MARKS=[('planet','Planet',BLUE),('open','Open door','#F3EFE6'),('crew','The crew',CORAL),('chat','Always replying','#0B8F63'),('shop','Your shop',SUN),
 ('done','Done',NAVY),('voice','Voice','#A9DBFF'),('pair','Side by side','#FFC6D3'),('day','Day and night','#FFE0CC'),('kolam','Kolam','#B0142F')]
def path(pts,close=False): return 'M'+'L'.join(f'{x:.2f} {-y:.2f}' for x,y in pts)+('Z' if close else '')
def poly(g):
    gs=g.geoms if hasattr(g,'geoms') else [g]
    return ''.join(path(list(p.exterior.coords)[:-1],1)+''.join(path(list(i.coords)[:-1],1) for i in p.interiors) for p in gs)
def st(d,c,w): return f'<path d="{d}" fill="none" stroke="{c}" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round"/>'
def ci(x,y,r,c): return f'<circle cx="{x:.2f}" cy="{-y:.2f}" r="{r:.2f}" fill="{c}"/>'
def fl(d,c): return f'<path d="{d}" fill="{c}" fill-rule="evenodd"/>'
def body(k,bg):
    if k=='planet':
        f=[ring3(t) for t in range(180,361,2)]; b=[ring3(t) for t in range(0,181,2)]; m=ring3(12)
        return st(path(b),WHITE,5)+ci(0,0,20.5,bg)+ci(0,0,18,WHITE)+st(path([ring3(t) for t in range(222,319,2)]),bg,9.6).replace('round" stroke-linejoin','butt" stroke-linejoin')+st(path(f),WHITE,5)+ci(*m,8,bg)+ci(*m,5.6,SUN)
    if k=='open': return st(path(arc(26,84,366)),BLUE,13)+ci(26*math.cos(math.radians(45)),26*math.sin(math.radians(45)),7.4,CORAL)
    if k=='crew': return ''.join(ci(x,y,r,NAVY if i==0 else WHITE) for i,(x,y,r) in enumerate(CREW8))
    if k=='chat': return fl(poly(bubble()),WHITE)+''.join(ci(x,1,3.7,WHITE if x<9 else SUN) for x in(-10.5,0,10.5))
    if k=='shop': return st(path(arc(25.5,180,360,cy=2)),NAVY,12)+ci(0,-9.5,6.4,CORAL)+''.join(fl(poly(s),CORAL if i%2==0 else WHITE) for i,s in enumerate(awning()))
    if k=='done': return st(path(arc(27,84,350)),WHITE,9.5)+st(path(TICK),NAVY,17)+st(path(TICK),MINT,9.5)
    if k=='voice':
        o=''
        for x,h,q in BARS:
            if q>2: o+=st(path([(x,h-3.1),(x,q+3.1)]),NAVY,6.2)+st(path([(x,-h+3.1),(x,-q-3.1)]),NAVY,6.2)
            else: o+=st(path([(x,h-3.1),(x,-h+3.1)]),NAVY,6.2)
        return o+ci(0,0,6,CORAL)
    if k=='pair': return ''.join(st(path(p),c,13)+ci(q*math.cos(math.radians(h)),q*math.sin(math.radians(h)),7,c) for (p,q,h),c in zip(PAIR,(NAVY,'#F0325F')))
    if k=='day': return fl(poly(crescent()),'#1B2FA0')+ci(12,11,14.5,CORAL)
    if k=='kolam':
        N=720; W=3.7; T=[2*math.pi*i/N for i in range(N+1)]; o=st(path([kolam(t) for t in T],1),WHITE,W)
        for q in range(4): # the strand that goes over
            c=math.pi/2*q
            lo,hi=.05,math.pi/4-.01; f=lambda t: 20.5*math.sin(t)-11.5*math.sin(5*t)
            t0=next(t for t in (lo+(hi-lo)*i/400 for i in range(400)) if f(t)>0)
            seg=[kolam(c+t0-.11+.22*i/20) for i in range(21)]; lng=[kolam(c+t0-.2+.4*i/30) for i in range(31)]
            o+=st(path(seg),bg,W+3.4).replace('round" stroke-linejoin','butt" stroke-linejoin')+st(path(lng),WHITE,W)
        return o+''.join(ci(x,y,2.5,SUN) for x,y in KDOTS)
def svg(k,bg,tile=True,rx=22): return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="-50 -50 100 100">'+(f'<rect x="-50" y="-50" width="100" height="100" rx="{rx}" fill="{bg}"/>' if tile else '')+body(k,bg)+'</svg>'
if __name__=='__main__':
    import os,json; os.makedirs('svg',exist_ok=True)
    for i,(k,n,bg) in enumerate(MARKS): open(f'svg/{i+1:02d}-{k}.svg','w').write(svg(k,bg))
