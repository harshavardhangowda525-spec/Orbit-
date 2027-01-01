/**
 * Orbit's opening, drawn live: the logo as real 3D shapes, lit and shaded for every pixel, sixty times a second.
 * The coral ball flies in and draws the ring behind it like molten glass; the ring cools to Orbit blue, the ball hops into
 * its gap, a light passes over, and we go through the ring into the app.
 *
 * Runs in a worker on its own canvas, so the app can load at full speed behind it. Browsers that cannot do that load the
 * same file as a page script. See components/ui/Opening.tsx.
 */
const VERT = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';

// One unit is the radius of the ring (26 in the logo, which is drawn on a 100 x 100 tile).
const FRAG = `precision highp float;
uniform vec2 size;      // canvas, in pixels
uniform float unit;     // pixels in one unit
uniform float time, heat, grown, tube, pull, wobble, sweep, hole, fade;
uniform vec4 ball;      // where it is, and its radius
uniform vec4 spin;      // how far the ball has rolled (cos, sin), and the ring's half length (sin, cos)
uniform vec2 mid;       // direction of the middle of the ring
uniform mat3 cam;

const vec3 BLUE = vec3(.018, .095, .91), SKY = vec3(.10, .42, 1.), CORAL = vec3(1., .105, .04), PAPER = vec3(.965, .935, .885);
const float FLOOR = -.40;

float hash(vec3 p){ p = fract(p*.3183+.1); p *= 17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float noise(vec3 x){
  vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
  return mix(mix(mix(hash(i), hash(i+vec3(1,0,0)), f.x), mix(hash(i+vec3(0,1,0)), hash(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i+vec3(0,0,1)), hash(i+vec3(1,0,1)), f.x), mix(hash(i+vec3(0,1,1)), hash(i+vec3(1,1,1)), f.x), f.y), f.z);
}
float ring(vec3 p){
  if (grown < .5) return 9.;
  vec2 q = vec2(abs(p.x*mid.y-p.y*mid.x), dot(p.xy, mid));
  float k = spin.w*q.x > spin.z*q.y ? dot(q, spin.zw) : length(q);
  float w = wobble*(q.x*q.x-q.y*q.y);
  return sqrt(max(dot(p, p)+1.-2.*k, 0.))-tube*(1.+w);
}
float sphere(vec3 p){ return length(p-ball.xyz)-ball.w; }
float map(vec3 p){
  float a = ring(p), b = sphere(p), h = max(pull-abs(a-b), 0.)/max(pull, .001);
  return min(a, b)-h*h*pull*.25;
}
vec3 normal(vec3 p){
  vec2 e = vec2(.0015, -.0015);
  return normalize(e.xyy*map(p+e.xyy)+e.yyx*map(p+e.yyx)+e.yxy*map(p+e.yxy)+e.xxx*map(p+e.xxx));
}
float box(vec2 p, vec2 b, float s){ vec2 d = abs(p)-b; return 1.-smoothstep(0., s, length(max(d, 0.))); }

// The studio around the logo: a big soft window, a tall strip, a low fill, and the light that passes over at the end.
vec3 studio(vec3 d){
  vec3 c = mix(vec3(.30, .29, .30), vec3(.72, .76, .86), smoothstep(-.4, .9, d.y));
  vec2 w = d.xy/max(d.z+.35, .08);
  float win = box(w-vec2(-.42, .62), vec2(.30, .22), .07);
  win *= 1.-.55*box(w-vec2(-.42, .62), vec2(.012, 1.), .012);
  float front = smoothstep(-.1, .25, d.z);
  c += front*(win*5.5+box(w-vec2(.95, .05), vec2(.05, .75), .12)*1.9)*vec3(1., .985, .96);
  c += box(w-vec2(-.1, -1.05), vec2(.9, .05), .3)*vec3(.45, .55, .95);
  float pass = dot(d.xy, vec2(.85, .53))-sweep;
  c += front*(exp(-pass*pass*260.)*3.6+exp(-pass*pass*22.)*.5);
  return c;
}
float shadow(vec3 p, vec3 l){
  float s = 1., t = .05;
  for (int i = 0; i < 14; i++){ float d = map(p+l*t); s = min(s, 3.2*d/t); t += clamp(d, .05, .25); if (s < .01 || t > 2.6) break; }
  s = clamp(s, 0., 1.); return s*s*(3.-2.*s);
}
vec3 floorLight(vec3 p){
  vec3 l = normalize(vec3(-.55, .75, 1.25));
  float d = map(p), s = shadow(p, l), away = length(p.xy-ball.xyz.xy);
  float lift = ball.z-FLOOR;
  vec3 c = PAPER*(1.-.05*length(p.xy)*.5);
  c *= .985+.03*noise(p*vec3(46., 46., 1.));                                     // the paper's own grain
  vec3 through = mix(vec3(.60, .66, .86), vec3(.96, .68, .58), exp(-away*away*5.)); // light coming through coloured glass
  c *= mix(through, vec3(1.), s);
  c *= 1.-.34*exp(-6.*max(d-.06, 0.))*step(.01, tube+ball.w);
  c += CORAL*(.10+.55*heat)*exp(-away*away/(.10+lift*lift*.5))*ball.w*2.2;
  c += vec3(.25, .42, 1.)*.07*exp(-3.5*abs(length(p.xy)-.62))*smoothstep(.1, .25, tube)*(1.-pull*3.);
  return c;
}
vec3 glass(vec3 p, vec3 rd){
  vec3 n = normal(p), v = -rd, r = reflect(rd, n);
  float a = ring(p), b = sphere(p), red = smoothstep(-.06, .06, a-b);
  float nv = clamp(dot(n, v), 0., 1.), fres = .045+.955*pow(1.-nv, 5.);
  vec3 l = normalize(vec3(-.55, .75, 1.25));
  float ao = clamp(.45+.55*(p.z-FLOOR)/.5, 0., 1.);

  // Inside the ring: pigment that drifts below the surface, with soft bright currents.
  vec3 in3 = refract(rd, n, .68), q = p+in3*.16;
  float flow = noise(q*3.1+vec3(0., 0., time*.5)); flow = noise(q*5.+flow*2.4+vec3(time*.25, 0., 0.));
  float thick = smoothstep(.0, 1., nv);
  vec3 c = mix(SKY, BLUE, clamp(thick*.80+flow*.42, 0., 1.));
  float lit = clamp(dot(n, l)*.5+.5, 0., 1.);
  c *= .16+.98*lit*lit;
  float vein = noise(q*vec3(2.6, 2.6, 4.)+flow*1.3+vec3(0., time*.3, 0.)); vein = smoothstep(.42, .95, 1.-abs(vein*2.-1.));
  c += vec3(.03, .16, .80)*vein*thick*.20;
  c += SKY*.75*pow(clamp(dot(in3, normalize(vec3(.55, -.75, -.55))), 0., 1.), 5.)*(1.-nv*.5);   // light gathered on the far side

  // Inside the ball: a swirl of lighter glass that turns as it rolls.
  vec3 o = (p+in3*.12-ball.xyz)/max(ball.w, .01);
  o.xz = mat2(spin.x, -spin.y, spin.y, spin.x)*o.xz; o.xy = mat2(spin.x, -spin.y, spin.y, spin.x)*o.xy;
  float band = sin(o.y*5.+noise(o*2.2)*5.5)*.5+.5;
  vec3 k = mix(CORAL*vec3(.90, .62, .55), vec3(1., .30, .12), band*.62);
  k *= .50+.66*clamp(dot(n, l)*.5+.5, 0., 1.);
  k += vec3(1., .33, .10)*(.30*pow(1.-nv, 2.)+.35*pow(clamp(dot(in3, l), 0., 1.), 2.));
  k = mix(k, mix(vec3(1., .16, .02), vec3(1.9, 1.02, .34), nv*nv)*(.72+.45*band), heat*.92);

  // Fresh from the ball the ring is still molten, and cools along its length.
  vec3 tob = ball.xyz-p; float far = length(tob), glow = heat*exp(-max(far-ball.w, 0.)*2.3);
  c = mix(c, mix(vec3(.95, .07, .10), vec3(1.7, .62, .14), glow*glow)*(.55+.6*nv), smoothstep(.06, .75, glow));
  c += CORAL*(.10+.5*heat)*clamp(dot(n, tob/far)*.6+.4, 0., 1.)/(1.+far*far*9.);
  c = mix(c, k, red)*ao;

  // Clear coat: the studio, and the two shapes seen in each other.
  vec3 e = studio(r);
  float bb = dot(-tob, r), cc = dot(tob, tob)-ball.w*ball.w, h = bb*bb-cc;
  if (red < .5 && h > 0. && bb < 0.) e = mix(e, CORAL*(1.1+heat), smoothstep(0., .02, h));
  if (red > .5 && grown > .5){ float t = .06, m = 1.; for (int i = 0; i < 9; i++){ float d = ring(p+r*t); m = min(m, d); t += max(d, .03); } e = mix(vec3(.08, .2, .95), e, smoothstep(.0, .05, m)); }
  e = mix(e, PAPER*.55, smoothstep(.0, .45, -r.z));
  vec3 film = .5+.5*cos(6.283*(nv*1.35+vec3(0., .33, .67)));                     // the faint rainbow of a thin coating
  c += e*fres*(.85+.35*film)+max(e-1.2, 0.)*.105;
  return c;
}
void main(){
  vec2 uv = (gl_FragCoord.xy-.5*size)/unit;
  const float D = 14.;
  vec3 ro = cam*vec3(0., 0., D), rd = cam*normalize(vec3(uv, -D));
  float tf = rd.z < -.02 ? (FLOOR-ro.z)/rd.z : 60.;
  vec3 fp = ro+rd*tf;
  vec3 c = tf < 30. && dot(fp.xy, fp.xy) < 14. ? floorLight(fp) : PAPER*.9;
  c = mix(c, PAPER*.905, smoothstep(1.6, 3.6, length(fp.xy)));
  float alpha = hole > 0. ? smoothstep(hole-.10, hole+.02, length(fp.xy)) : 1.;

  // Only walk the rays that can meet the logo.
  float b = dot(ro, rd), R = max(1.42, length(ball.xyz)+ball.w+.1), h = b*b-dot(ro, ro)+R*R;
  if (h > 0.){
    float t = max(-b-sqrt(h), .5), end = -b+sqrt(h), px = 1.3/unit, best = 1e3, at = t, hit = 0.;
    for (int i = 0; i < 56; i++){
      float d = map(ro+rd*t);
      if (d < best){ best = d; at = t; }
      if (d < .0012){ hit = 1.; break; }
      t += d*.92; if (t > end) break;
    }
    float cover = hit > .5 ? 1. : 1.-smoothstep(0., px, best);                    // soft edge, one pixel wide
    if (cover > .004){ c = mix(c, glass(ro+rd*at, rd), cover); alpha = max(alpha, cover); }
  }
  c = c*(1.+c*.06)/(1.+c*.16);                                                    // hold the bright lights
  c = pow(clamp(c, 0., 1.), vec3(.4545));
  c += (hash(vec3(gl_FragCoord.xy, 1.))-.5)/255.;
  alpha *= fade;
  gl_FragColor = vec4(c*alpha, alpha);
}`;

const rad = Math.PI / 180, clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const u = clamp((x - a) / (b - a)); return u * u * (3 - 2 * u); };
const inOut = (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
const mix = (a, b, u) => a + (b - a) * u;

const DRAWN = 1.5, LEAVE = 2.3, END = 2.95; // seconds: the ball is home, we start through the ring, the app is there
const FROM = 84, TO = 366, HOME = 405; // degrees: where the ring starts and ends, and the ball's place in its gap

/** Everything that moves, at one moment. */
function pose(t) {
  const u = clamp((t - 0.3) / (DRAWN - 0.3));
  const settle = t > DRAWN ? t - DRAWN : 0;
  const angle = mix(FROM, HOME, inOut(u)) + 3.5 * Math.exp(-7 * settle) * Math.sin(17 * settle);
  const len = clamp(angle - FROM, 0, TO - FROM);
  const free = smooth(TO, TO + 22, angle); // the ball has let go of the ring
  const since = Math.max(0, t - 1.16);
  const fly = smooth(-0.08, 0.5, t), a = angle * rad;
  const hop = 0.34 * Math.sin(Math.PI * clamp((angle - TO) / (HOME - TO))) * (t < DRAWN ? 1 : 0);
  const ball = [mix(-1.5, Math.cos(a), fly), mix(-1.9, Math.sin(a), fly), mix(2.9, 0, fly) + hop, 0.2846 * smooth(-0.05, 0.3, t)];
  const half = (len / 2) * rad, middle = (FROM + len / 2) * rad;
  const look = inOut(clamp((t - 0.05) / 1.75));
  const tilt = mix(-58, 0, look) * rad, turn = mix(-38, 0, look) * rad;
  const ct = Math.cos(tilt), st = Math.sin(tilt), cz = Math.cos(turn), sz = Math.sin(turn);
  return {
    ball, angle: a,
    spin: [Math.cos(a * 2.2), Math.sin(a * 2.2), Math.sin(half), Math.cos(half)],
    mid: [Math.cos(middle), Math.sin(middle)],
    grown: len > 4 ? 1 : 0,
    tube: 0.25 * smooth(2, 26, len),
    pull: 0.3 * (1 - free),
    heat: smooth(0, 0.3, t) * (1 - smooth(1.0, 1.75, t)),
    wobble: free > 0 ? 0.11 * Math.exp(-5.5 * since) * Math.sin(24 * since) : 0,
    sweep: mix(-1.5, 1.5, clamp((t - 1.5) / 0.85)),
    // Column by column: turn about the logo's own axis, after tilting back.
    cam: [cz, sz, 0, -sz * ct, cz * ct, st, sz * st, -cz * st, ct],
    leave: clamp((t - LEAVE) / (END - LEAVE)),
  };
}

/** Starts on a canvas. `say` hears 'ready' at the first picture, 'done' at the end, or 'no' when this device cannot draw it. */
function opening(canvas, w, h, dpr, say, still) {
  const gl = canvas.getContext('webgl', { alpha: true, antialias: false, depth: false, powerPreference: 'high-performance', preserveDrawingBuffer: !!still });
  if (!gl) return say('no');
  const shader = (kind, text) => { const s = gl.createShader(kind); gl.shaderSource(s, text); gl.compileShader(s); return s; };
  const prog = gl.createProgram(), parts = [shader(gl.VERTEX_SHADER, VERT), shader(gl.FRAGMENT_SHADER, FRAG)];
  parts.forEach((s) => gl.attachShader(prog, s));
  gl.linkProgram(prog);
  const later = gl.getExtension('KHR_parallel_shader_compile');

  let scale = Math.min(dpr, 2, Math.sqrt(1.5e6 / (w * h))), at = {}, begun = 0, last = 0, slow = 0, skipped = 0;
  const fit = () => { canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale); gl.viewport(0, 0, canvas.width, canvas.height); };
  const set = (n, v) => {
    const u = at[n] ?? (at[n] = gl.getUniformLocation(prog, n));
    if (typeof v === 'number') gl.uniform1f(u, v);
    else if (v.length === 9) gl.uniformMatrix3fv(u, false, v);
    else gl[`uniform${v.length}fv`](u, v);
  };
  const draw = (t) => {
    const p = pose(t), base = 0.24 * Math.min(w, h * 0.72, 640) * mix(0.86, 1, smooth(0, 1.6, t));
    const out = Math.hypot(w, h) / 2 / (base * 0.7), go = p.leave * p.leave * (3 - 2 * p.leave);
    set('size', [canvas.width, canvas.height]);
    set('unit', base * scale * Math.pow(out * 1.12, go * go));
    set('time', t);
    set('hole', p.leave ? 0.001 + 0.8 * smooth(0, 0.42, p.leave) : 0);
    set('fade', 1 - smooth(0.86, 1, p.leave));
    for (const k of ['heat', 'grown', 'tube', 'pull', 'wobble', 'sweep', 'ball', 'spin', 'mid', 'cam']) set(k, p[k]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const frame = (now) => {
    if (!begun) {
      if (later && !gl.getProgramParameter(prog, later.COMPLETION_STATUS_KHR)) return requestAnimationFrame(frame);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return say('no');
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(gl.getAttribLocation(prog, 'a'), 2, gl.FLOAT, false, 0, 0);
      fit();
      begun = last = now;
      draw(0);
      say('ready');
      return still ? undefined : requestAnimationFrame(frame);
    }
    // A phone that cannot keep up gets fewer pixels, never a slower film.
    slow = now - last > 24 ? slow + 1 : Math.max(0, slow - 0.5);
    last = now;
    if (slow >= 3 && scale > 0.6) { scale = Math.max(0.6, scale * 0.72); slow = 0; fit(); }
    const t = (now - begun) / 1000 + skipped;
    if (t >= END) { say('done'); gl.getExtension('WEBGL_lose_context')?.loseContext(); return; }
    draw(t);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  return { draw, skip: () => { if (begun && (last - begun) / 1000 + skipped < LEAVE) skipped = LEAVE - (last - begun) / 1000; } };
}

if (typeof document === 'undefined') {
  let film;
  onmessage = ({ data: d }) => { if (d === 'skip') film?.skip(); else film = opening(d.canvas, d.w, d.h, d.dpr, (m) => postMessage(m)); };
} else self.orbitOpening = opening;
