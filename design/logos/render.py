"""Renders one Orbit mark in Blender: render.py <key> <frames|all> <size> <samples>. No keyframes: every frame is built from pose(time)."""
import sys, os, math, bpy
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import marks as M
from mathutils import Matrix, Vector
from PIL import Image
KEY, WHICH, SIZE, SAMPLES = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
FPS, N = 24, 63
BG = {k: b for k, _, b in M.MARKS}[KEY]
WHITE, NAVY, BLUE, CORAL, SUN, MINT = M.WHITE, M.NAVY, M.BLUE, M.CORAL, M.SUN, M.MINT
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene
S.render.engine = 'CYCLES'; S.cycles.device = 'CPU'; S.cycles.samples = SAMPLES; S.cycles.use_denoising = True; S.cycles.max_bounces = 3; S.cycles.caustics_reflective = S.cycles.caustics_refractive = False; S.cycles.denoising_prefilter = 'FAST'; S.cycles.denoising_quality = 'BALANCED'
S.render.resolution_x = S.render.resolution_y = SIZE; S.render.use_persistent_data = False
S.render.image_settings.file_format = 'PNG'; S.render.image_settings.color_mode = 'RGBA'
S.view_settings.view_transform = 'Standard'
lin = lambda h: tuple(((c/255+.055)/1.055)**2.4 if c/255 > .04045 else c/255/12.92 for c in (int(h[i:i+2], 16) for i in (1, 3, 5)))
W = bpy.data.worlds.new('w'); S.world = W; W.use_nodes = True
bgn = W.node_tree.nodes.get('Background') or W.node_tree.nodes.new('ShaderNodeBackground')
if not bgn.outputs[0].links:
    o = W.node_tree.nodes.new('ShaderNodeOutputWorld'); W.node_tree.links.new(bgn.outputs[0], o.inputs[0])
bgn.inputs[0].default_value = (1, 1, 1, 1); bgn.inputs[1].default_value = .42
def light(at, size, power):
    d = bpy.data.lights.new('l', 'AREA'); d.size = size; d.energy = power; o = bpy.data.objects.new('l', d); S.collection.objects.link(o)
    o.location = at; o.rotation_euler = (Vector((0, 0, 0))-Vector(at)).to_track_quat('-Z', 'Y').to_euler()
G = .76
light((-230, 300, 420), 190, 1900000*G); light((330, 60, 300), 200, 420000*G); light((0, -330, 200), 160, 130000*G)
mats = {}
def mat(c):
    if c not in mats:
        m = bpy.data.materials.new(c); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
        b.inputs['Base Color'].default_value = (*lin(c), 1); b.inputs['Roughness'].default_value = .34
        b.inputs['Coat Weight'].default_value = .25; b.inputs['Coat Roughness'].default_value = .12;
        if c in (NAVY, '#1B2FA0'): b.inputs['Coat Weight'].default_value = .08; b.inputs['Specular IOR Level'].default_value = .3
        mats[c] = m
    return mats[c]
bpy.ops.mesh.primitive_plane_add(size=2000); wall = bpy.context.object; wall.data.materials.append(mat(BG)); q = mat(BG).node_tree.nodes['Principled BSDF']; q.inputs['Coat Weight'].default_value = 0; q.inputs['Roughness'].default_value = .9; q.inputs['Specular IOR Level'].default_value = 0; mats.clear()
cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); S.collection.objects.link(cam); S.camera = cam; cam.data.clip_end = 5000
DIST = 520; cam.data.angle = 2*math.atan(50/(DIST-6))
CORNER = []
_a, _b, _c = M.TICK; _u = Vector(_a)-Vector(_b); _v = Vector(_c)-Vector(_b); _p = Vector(_b)+_u.normalized()*2.2; _q = Vector(_b)+_v.normalized()*2.2
for _i in range(13): _k = _i/12; CORNER.append(tuple((1-_k)**2*_p+2*_k*(1-_k)*Vector(_b)+_k*_k*_q))
made = []
def add(o): S.collection.objects.link(o); made.append(o); return o
_ball = None
def ball(x, y, z, r, c):
    global _ball
    if r <= .05: return
    if _ball is None:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=72, ring_count=36); q = bpy.context.object; bpy.ops.object.shade_smooth(); _ball = q.data; bpy.data.objects.remove(q)
    me = _ball.copy(); me.materials.append(mat(c)); o = add(bpy.data.objects.new('b', me)); o.location = (x, y, z); o.scale = (r, r, r)
def tube(pts, w, c, close=False, z=None):
    """A round rod through the points (x, y[, z]), with round ends."""
    z = w/2 if z is None else z
    pts = [(p[0], p[1], (p[2] if len(p) > 2 else 0)+z) for p in pts]
    if len(pts) < 2: return ball(*pts[0], w/2, c) if pts else None
    cu = bpy.data.curves.new('t', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = w/2; cu.bevel_resolution = 10; cu.materials.append(mat(c))
    s = cu.splines.new('POLY'); s.points.add(len(pts)-1); s.use_cyclic_u = close; s.use_smooth = True
    for p, q in zip(s.points, pts): p.co = (*q, 1)
    add(bpy.data.objects.new('t', cu))
    if not close: ball(*pts[0], w/2, c); ball(*pts[-1], w/2, c)
def slab(g, c, depth=7, bevel=1.6, at=(0, 0, 0), rot=0, k=1):
    """A thick cut-out with soft edges, from a flat outline."""
    if k <= .01: return
    g = g.buffer(-bevel-.45, quad_segs=32).buffer(.45, quad_segs=32)
    cu = bpy.data.curves.new('s', 'CURVE'); cu.dimensions = '2D'; cu.fill_mode = 'BOTH'; cu.extrude = depth/2-bevel; cu.bevel_depth = bevel; cu.bevel_resolution = 6; cu.materials.append(mat(c))
    for p in (g.geoms if hasattr(g, 'geoms') else [g]):
        for ring in [p.exterior, *p.interiors]:
            co = list(ring.simplify(.01).coords)[:-1]; s = cu.splines.new('POLY'); s.points.add(len(co)-1); s.use_cyclic_u = True
            for a, b in zip(s.points, co): a.co = (b[0], b[1], 0, 1)
    o = add(bpy.data.objects.new('s', cu)); o.location = (at[0], at[1], at[2]+depth/2); o.rotation_euler = (0, 0, rot); o.scale = (k, k, k)
# ---- time
def lerp(a, b, u): return a+(b-a)*u
def seg(t, a, b): return min(1, max(0, (t-a)/(b-a)))
out = lambda u: 1-(1-u)**3
both = lambda u: u*u*u*(u*(6*u-15)+10)
def pop(u, s=1.7): u -= 1; return 1+(s+1)*u**3+s*u**2 if u > -1 else 0
def fall(u):
    """Drops and settles with one small bounce: 1 up, 0 down."""
    return 1-(u/.62)**2 if u < .62 else .16*math.sin(math.pi*(u-.62)/.38)*(1 if u < 1 else 0)
def pose(t):
    if KEY == 'planet':
        z = 41; p = pop(seg(t, 0, .7), 1.2); ball(0, 0, z, 18*p, WHITE)
        g = out(seg(t, .15, 1.5)); squash = lerp(33, 9.5, both(seg(t, .3, 2.1))); rot = lerp(-46, 24, both(seg(t, .2, 2.2)))
        rx = 37*pop(seg(t, .12, .85), 1.1); deep = math.sqrt(max(0, 37**2-squash**2))/37
        P = lambda a: (*M.ring3(a, rx, squash*rx/37, rot), -rx*deep*math.sin(math.radians(a)))
        if rx > 1: tube([P(a) for a in range(0, 360, 2)], 5*min(1, rx/20), WHITE, True, z)
        a = 12-620*(1-out(seg(t, .5, 2.6))); m = P(a); ball(m[0], m[1], m[2]+z, 6.4*pop(seg(t, .5, .85)), SUN)
    elif KEY == 'open':
        u = both(seg(t, 0, 1.25)); tube(M.arc(26, 84, lerp(85, 366, u)), 13, BLUE)
        # The ball comes in on the ring's own path and drops into the opening.
        q = seg(t, .75, 2.2); a = math.radians(45-400*(1-out(q))); r = 26+16*(1-both(seg(t, 1.3, 2.15))); h = 7.4+15*(1-both(seg(t, 1.35, 2.2)))
        ball(r*math.cos(a), r*math.sin(a), h, 7.4*pop(seg(t, .75, 1.05)), CORAL)
    elif KEY == 'crew':
        for i, (x, y, r) in enumerate(M.CREW8):
            u = out(seg(t, .1+.13*(7-i)*.6, 1.55+.09*i)); a = math.radians(45-45*i-300*(1-u)); R = 27*u
            hop = 9*math.sin(math.pi*seg(t, 1.45+.06*i, 1.8+.06*i))
            ball(R*math.cos(a), R*math.sin(a), 9.2+hop, r*pop(seg(t, .05*i, .5+.05*i)), NAVY if i == 0 else WHITE)
    elif KEY == 'chat':
        k = pop(seg(t, .05, .75), 1.5); slab(M.bubble(), WHITE, 10, 2.6, (-26*(1-k), -26*(1-k), 0), math.radians(-24*(1-k)), k)
        for i, x in enumerate((-10.5, 0, 10.5)):
            b = sum(abs(math.sin(math.pi*seg(t, s+.13*i, s+.36+.13*i))) for s in (.95, 1.45)); e = pop(seg(t, .65+.1*i, .95+.1*i))
            ball(x, 1+6*b, 4+3*b, 3.7*e, SUN if i == 2 else WHITE)
    elif KEY == 'shop':
        u = both(seg(t, 0, .9)); tube(M.arc(25.5, 270-90*max(u, .01), 270+90*max(u, .01), cy=2), 12, NAVY)
        d = seg(t, .45, 1.05); ball(0, -9.5, 6.4+34*fall(d) if d else 60, 6.4*seg(t, .4, .55), CORAL)
        for i, s in enumerate(M.awning()):
            q = seg(t, .85+.15*i, 1.5+.15*i)
            if q > 0: slab(s, CORAL if i % 2 == 0 else WHITE, 9, 1.5, (0, 30*(1-out(min(1, q/.62))), 6+46*fall(q)), 0, 1)
    elif KEY == 'done':
        u = both(seg(t, .05, 1.2)); tube(M.arc(27, 84, lerp(85, 350, u)), 9.5, WHITE)
        L = [math.dist(M.TICK[0], M.TICK[1]), math.dist(M.TICK[1], M.TICK[2])]; q = both(seg(t, 1.0, 1.75))*sum(L)
        if t > 1.0:
            pts = [M.TICK[0]]
            if q > L[0]+2.6: pts += [*CORNER, tuple(lerp(a, b, (q-L[0])/L[1]) for a, b in zip(M.TICK[1], M.TICK[2]))]
            else: pts += [tuple(lerp(a, b, min(1, max(.01, q/L[0]))) for a, b in zip(M.TICK[0], M.TICK[1]))]
            tube([(x, y) for x, y in pts], 9.5, MINT, z=7+16*(1-pop(seg(t, 1.0, 2.0), 1.4)))
    elif KEY == 'voice':
        s = both(seg(t, 1.2, 2.1)); g = out(seg(t, 0, .4))
        for i, (x, h, q) in enumerate(M.BARS):
            v = 6+13*abs(math.sin(t*6.2+i*1.25))*(.55+.45*math.cos(i-3)) + 5*abs(math.sin(t*9.7+i*2.1))
            H = lerp(v*g+3.2, h, s); Q = lerp(0, q, s) if q > 2 else 0
            if Q > 1.2:
                tube([(x, H-3.1), (x, Q+3.1)], 6.2, NAVY, z=4); tube([(x, -H+3.1), (x, -Q-3.1)], 6.2, NAVY, z=4)
            else: tube([(x, H-3.1), (x, -H+3.1)], 6.2, NAVY, z=4)
        ball(0, 0, 6+10*(1-out(seg(t, 1.6, 2.2))), 6*pop(seg(t, 1.6, 2.15)), CORAL)
    elif KEY == 'pair':
        for i, ((p, q, h), c) in enumerate(zip(M.PAIR, (NAVY, '#F0325F'))):
            u = both(seg(t, 0, 2.0)); a = math.radians(-250*(1-u)); far = 24*(1-both(seg(t, .5, 1.8))); d = math.radians(172+180*i)
            hop = 11*math.sin(math.pi*seg(t, 1.3, 1.95))*(1 if i else .4)
            f = lambda x, y: (x*math.cos(a)-y*math.sin(a)+far*math.cos(d+a), x*math.sin(a)+y*math.cos(a)+far*math.sin(d+a))
            k = pop(seg(t, .1*i, .5+.1*i), 1.2)
            if k > .05: tube([tuple(k*v for v in f(*xy)) for xy in p], 13*k, c); b = f(q*math.cos(math.radians(h)), q*math.sin(math.radians(h))); ball(b[0]*k, b[1]*k, 7+hop, 7*k, c)
    elif KEY == 'day':
        u = both(seg(t, 0, 1.8)); k = pop(seg(t, 0, .7), 1.1); slab(M.crescent(), '#1B2FA0', 11, 1.6, (0, 0, 0), math.radians(200*(1-u)), k)
        q = pop(seg(t, .8, 2.2), .9); ball(lerp(-34, 12, q), lerp(-46, 11, q), 14.5+10*math.sin(math.pi*seg(t, .8, 2.2)), 14.5*out(seg(t, .75, 1.2)), CORAL)
    elif KEY == 'kolam':
        for i, (x, y) in enumerate(M.KDOTS): d = seg(t, .1*i, .55+.1*i); ball(x, y, 2.5+26*fall(d) if d else 40, 2.5*min(1, d*6), SUN)
        u = both(seg(t, .45, 2.35)); n = int(720*u); w = 3.7
        pts = [(*M.kolam(2*math.pi*i/720+.6), 2.3*math.sin(4*(2*math.pi*i/720+.6))) for i in range(max(n, 1))]
        if t > .45: tube(pts, w, WHITE, u >= 1, z=4.3)
def shoot(i, path):
    global made
    for o in made: bpy.data.objects.remove(o)
    made = []
    for col in (bpy.data.curves, bpy.data.meshes):
        for d in list(col):
            if d.users == 0 and d is not _ball: col.remove(d)
    t = i/FPS; pose(t)
    e = 1-both(seg(t, .1, 2.35)); tilt, turn = math.radians(40*e), math.radians(-22*e)
    d = Vector((math.sin(turn)*math.cos(tilt), -math.sin(tilt), math.cos(turn)*math.cos(tilt))); cam.location = d*DIST+Vector((0, 0, 6))
    x = Vector((0, 1, 0)).cross(d).normalized(); cam.rotation_euler = Matrix((x, d.cross(x), d)).transposed().to_euler(); cam.data.angle = 2*math.atan((50+5*e)/(DIST-6))
    S.render.filepath = path; bpy.ops.render.render(write_still=True)
if __name__ == '__main__':
    d = f'out/{KEY}'; os.makedirs(d, exist_ok=True)
    for i in (range(N) if WHICH == 'all' else map(int, WHICH.split(','))): shoot(i, os.path.abspath(f'{d}/{i:03d}.png'))
