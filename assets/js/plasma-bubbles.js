/*!
 * Equatorial plasma bubble background (WebGL2).
 * Solves the collisional ionospheric interchange (Rayleigh–Taylor) model on the GPU:
 *   ∂n/∂t + V·∇n = P − L,   V = E×B/B²,   ∇·(n∇φ) = (g/ν_in) ∂n/∂x
 * Depleted plasma at the bottomside of the F layer rises in bubbles by E×B drift.
 * Production and loss slowly rebuild the layer and new seeds arrive every few seconds,
 * so the simulation runs continuously. Colours follow the site's light or dark theme.
 * Click empty background to seed a bubble. Respects prefers-reduced-motion.
 * Page changes are seamless: on leaving a page the density field (16-bit, log-encoded) and a
 * small still frame are kept in sessionStorage; the next page shows the frame at once (see the
 * inline <head> script) and resumes the same simulation without warm-up or fade.
 * Usage: <canvas id="plasma-bg" aria-hidden="true"></canvas> + this script (defer).
 */
(function () {
  'use strict';
  var cv = document.getElementById('plasma-bg');
  if (!cv) return;
  // Position the canvas here too, so a cached older stylesheet cannot leave it in the page flow
  var st = cv.style;
  st.position = 'fixed'; st.left = '0'; st.top = '0'; st.width = '100vw'; st.height = '100vh';
  if (window.CSS && CSS.supports('height', '100lvh')) st.height = '100lvh';
  st.zIndex = '-1'; st.pointerEvents = 'none'; st.display = 'block';

  var DT = 1 / 60;
  var ESF = [0.40, 0.11, 0.02];             // F-peak height, scale height (fraction of screen), density floor
  var G_DRIVE = 0.05;                        // g/ν_in in screen heights per second
  var QUAL = [{ sim: 200, dye: 900, it: 36 }, { sim: 150, dye: 640, it: 30 }, { sim: 112, dye: 460, it: 24 }];
  var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  var gl = cv.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
  if (!gl) return;
  var f32 = !!gl.getExtension('EXT_color_buffer_float');
  if (!f32 && !gl.getExtension('EXT_color_buffer_half_float')) return;
  var f32Lin = !!gl.getExtension('OES_texture_float_linear');

  var VS = '#version 300 es\nin vec2 aPos; out vec2 vUv;\nvoid main(){ vUv = aPos*0.5+0.5; gl_Position = vec4(aPos,0.0,1.0); }';
  var HEAD = '#version 300 es\nprecision highp float; precision highp sampler2D;\nin vec2 vUv; out vec4 o;\n';
  var N0 = 'uniform vec3 uEsf;\nfloat n0(float y){ float z=(y-uEsf.x)/uEsf.y; return uEsf.z+(1.0-uEsf.z)*exp(1.0-z-exp(-z)); }\n';
  var FS = {
    init: N0 + 'uniform vec3 uModes[16];\nconst float TAU=6.28318531;\nvoid main(){ float p=0.0; for(int i=0;i<16;i++) p+=uModes[i].y*cos(TAU*uModes[i].x*vUv.x+uModes[i].z);\n' +
      ' float zb=(vUv.y-(uEsf.x-1.2*uEsf.y))/uEsf.y; o=vec4(max(n0(vUv.y)*(1.0+p*exp(-zb*zb)),0.5*uEsf.z),0.0,0.0,1.0); }',
    phi: 'uniform sampler2D uPhi, uS; uniform vec2 uT; uniform float uG, uNmin;\nvoid main(){ vec2 tx=vec2(uT.x,0.0), ty=vec2(0.0,uT.y);\n' +
      ' float nC=max(texture(uS,vUv).x,uNmin), nL=max(texture(uS,vUv-tx).x,uNmin), nR=max(texture(uS,vUv+tx).x,uNmin), nB=max(texture(uS,vUv-ty).x,uNmin), nT=max(texture(uS,vUv+ty).x,uNmin);\n' +
      ' float fL=0.5*(nC+nL), fR=0.5*(nC+nR), fB=0.5*(nC+nB), fT=0.5*(nC+nT);\n if(vUv.y-uT.y<0.0) fB=0.0; if(vUv.y+uT.y>1.0) fT=0.0;\n' +
      ' float pL=texture(uPhi,vUv-tx).x, pR=texture(uPhi,vUv+tx).x, pB=texture(uPhi,vUv-ty).x, pT=texture(uPhi,vUv+ty).x;\n' +
      ' o=vec4((fL*pL+fR*pR+fB*pB+fT*pT-uG*0.5*(nR-nL))/(fL+fR+fB+fT),0.0,0.0,1.0); }',
    exb: 'uniform sampler2D uPhi; uniform vec2 uT;\nvoid main(){ float L=texture(uPhi,vUv-vec2(uT.x,0.0)).x, R=texture(uPhi,vUv+vec2(uT.x,0.0)).x, B=texture(uPhi,vUv-vec2(0.0,uT.y)).x, T=texture(uPhi,vUv+vec2(0.0,uT.y)).x;\n' +
      ' vec2 v=vec2(0.5*(T-B),-0.5*(R-L)); if(vUv.y<uT.y||vUv.y>1.0-uT.y) v.y=0.0; o=vec4(v,0.0,1.0); }',
    advect: N0 + 'uniform sampler2D uVel, uSrc; uniform vec2 uT; uniform float uDt, uRate;\nvoid main(){ vec2 v1=texture(uVel,vUv).xy; vec2 v2=texture(uVel,vUv-0.5*uDt*v1*uT).xy;\n' +
      ' float n=texture(uSrc,vUv-uDt*v2*uT).x; n+=uDt*uRate*(n0(vUv.y)-n); o=vec4(n,0.0,0.0,1.0); }',
    splat: 'uniform sampler2D uTarget; uniform vec2 uPoint; uniform float uRadius, uAspect, uMul;\nvoid main(){ vec2 d=vUv-uPoint; d.x-=floor(d.x+0.5); d.x*=uAspect;\n' +
      ' float g=exp(-dot(d,d)/(uRadius*uRadius)); vec4 b=texture(uTarget,vUv); b.x*=mix(1.0,uMul,g); o=b; }',
    encode: 'uniform sampler2D uS;\nvoid main(){ float n=max(texture(uS,vUv).x,1e-4); float v=clamp((log(n)*0.4342945+4.0)*0.2,0.0,1.0)*255.0;\n' +
      ' o=vec4(floor(v)/255.0,fract(v),0.0,1.0); }',
    decode: 'uniform sampler2D uE;\nvoid main(){ vec4 e=texture(uE,vUv); float v=e.r+e.g/255.0; o=vec4(pow(10.0,v*5.0-4.0),0.0,0.0,1.0); }',
    display: 'uniform sampler2D uS; uniform vec2 uST; uniform float uDark, uFade, uAspect, uTime; uniform vec3 uBg;\n' +
      'vec3 plasma(float t){ return clamp(vec3(0.05873234,0.02333671,0.54334018)+t*(vec3(2.17651463,0.23838342,0.75396046)+t*(vec3(-2.68946048,-7.45585114,3.11079994)+t*(vec3(6.13034835,42.34618815,-28.51885465)+t*(vec3(-11.10743619,-82.66631109,60.13984767)+t*(vec3(10.02306558,71.4136177,-54.07218656)+t*vec3(-3.65871384,-22.93153465,18.19190779)))))),0.0,1.0); }\n' +
      'float hash(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }\n' +
      'void main(){ vec2 dx=vec2(uST.x,0.0), dy=vec2(0.0,uST.y);\n' +
      ' float n=max(texture(uS,vUv).x,1e-3); float t=clamp((log(n)*0.4342945+2.0)*0.5,0.0,1.0);\n' +
      ' float lx=log(max(texture(uS,vUv+dx).x,1e-3))-log(max(texture(uS,vUv-dx).x,1e-3)); float ly=log(max(texture(uS,vUv+dy).x,1e-3))-log(max(texture(uS,vUv-dy).x,1e-3));\n' +
      ' float edge=clamp(length(vec2(lx,ly))*0.3,0.0,1.0); vec3 col;\n' +
      ' if(uDark>0.5){ col=mix(uBg, plasma(0.05+0.62*t), 0.15+0.42*t) + plasma(0.8)*edge*0.06; }\n' +
      ' else { vec3 lo=vec3(0.80,0.90,0.96), mid=vec3(0.36,0.66,0.80), hi=vec3(0.20,0.55,0.70);\n' +
      '  vec3 c=t<0.5?mix(lo,mid,t*2.0):mix(mid,hi,t*2.0-1.0); col=mix(uBg,c,0.08+0.32*t) + vec3(0.91,0.54,0.05)*edge*0.05; }\n' +
      ' vec2 c2=(vUv-0.5)*vec2(uAspect,1.0); float vig=1.0-0.3*smoothstep(0.4,1.25,length(c2));\n' +
      ' col=mix(uBg, col, uFade*(uDark>0.5?vig:1.0)); col+=(hash(gl_FragCoord.xy+fract(uTime)*91.0)-0.5)/255.0; o=vec4(col,1.0); }'
  };

  function shader(type, src) { var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }
  var vso, progs = {};
  try {
    vso = shader(gl.VERTEX_SHADER, VS);
    Object.keys(FS).forEach(function (k) {
      var p = gl.createProgram(); gl.attachShader(p, vso); gl.attachShader(p, shader(gl.FRAGMENT_SHADER, HEAD + FS[k]));
      gl.bindAttribLocation(p, 0, 'aPos'); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      var u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (var i = 0; i < n; i++) { var info = gl.getActiveUniform(p, i); u[info.name.replace(/\[0\]$/, '')] = { loc: gl.getUniformLocation(p, info.name), type: info.type }; }
      progs[k] = { p: p, u: u };
    });
  } catch (e) { if (window.console) console.warn('plasma-bg:', e); return; }
  gl.bindVertexArray(gl.createVertexArray());
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  function run(pr, uni, target) {
    gl.useProgram(pr.p); var unit = 0;
    for (var k in uni) {
      var d = pr.u[k]; if (!d) continue; var v = uni[k];
      if (d.type === gl.SAMPLER_2D) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, v.tex); gl.uniform1i(d.loc, unit++); }
      else if (d.type === gl.FLOAT) gl.uniform1f(d.loc, v);
      else if (d.type === gl.FLOAT_VEC2) gl.uniform2fv(d.loc, v);
      else if (d.type === gl.FLOAT_VEC3) gl.uniform3fv(d.loc, v);
    }
    if (target) { gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo); gl.viewport(0, 0, target.w, target.h); }
    else { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight); }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function target(w, h, full) {
    var tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    var filt = full && !f32Lin ? gl.NEAREST : gl.LINEAR;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filt); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filt);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, full ? gl.RGBA32F : gl.RGBA16F, w, h, 0, gl.RGBA, full ? gl.FLOAT : gl.HALF_FLOAT, null);
    var fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    var ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    return { tex: tex, fbo: fbo, w: w, h: h, ok: ok };
  }
  function dbl(w, h, full) { var a = target(w, h, full), b = target(w, h, full); return { read: a, write: b, swap: function () { var c = this.read; this.read = this.write; this.write = c; }, w: w, h: h, ok: a.ok && b.ok, all: [a, b] }; }
  function free(x) { if (x) (x.all || [x]).forEach(function (t) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); }); }

  // ---- carry the simulation across page loads (sessionStorage) ----
  var KEY_STATE = 'plasma-state', KEY_FRAME = 'plasma-frame', restored = false;
  function tex8(w, h, internal, format, data) {
    var tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, gl.UNSIGNED_BYTE, data || null);
    return tex;
  }
  function b64enc(u8) { var s = '', CH = 0x8000; for (var i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH)); return btoa(s); }
  function b64dec(str) { var s = atob(str), u8 = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i); return u8; }
  function readState() { try { return JSON.parse(sessionStorage.getItem(KEY_STATE)); } catch (e) { return null; } }
  function saveState() {
    if (!S || warm > 0) return;                  // nothing developed yet
    var f0 = fade;
    try {
      var sc = Math.min(1, 384 / Math.max(S.w, S.h)), ew = Math.max(8, Math.round(S.w * sc)), eh = Math.max(8, Math.round(S.h * sc));
      var tex = tex8(ew, eh, gl.RGBA8, gl.RGBA), fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      run(progs.encode, { uS: S.read }, { fbo: fbo, w: ew, h: eh });
      var px = new Uint8Array(ew * eh * 4), rg = new Uint8Array(ew * eh * 2);
      gl.readPixels(0, 0, ew, eh, gl.RGBA, gl.UNSIGNED_BYTE, px);
      for (var i = 0, j = 0; i < px.length; i += 4, j += 2) { rg[j] = px[i]; rg[j + 1] = px[i + 1]; }
      gl.deleteTexture(tex); gl.deleteFramebuffer(fbo);
      sessionStorage.setItem(KEY_STATE, JSON.stringify({ w: ew, h: eh, a: aspect, qi: qi, t: t, ns: nextSeed - t, d: b64enc(rg) }));
      // still frame for an instant backdrop on the next page (drawn before any script runs)
      fade = 1; render(); fade = f0;             // snapshot at full strength, even mid fade-in
      var c2 = document.createElement('canvas'), fw = 480;
      c2.width = fw; c2.height = Math.max(1, Math.round(fw * cv.height / cv.width));
      c2.getContext('2d').drawImage(cv, 0, 0, c2.width, c2.height);
      sessionStorage.setItem(KEY_FRAME, JSON.stringify({ th: th.dark ? 'dark' : 'light', u: c2.toDataURL('image/webp', 0.8) }));
    } catch (e) { /* storage full or readback unsupported: next page simply starts fresh */ }
  }
  function restoreState() {
    var st0 = readState();
    if (!st0 || !st0.d || Math.abs(st0.a - aspect) / aspect > 0.15) return false;
    try {
      var tex = tex8(st0.w, st0.h, gl.RG8, gl.RG, b64dec(st0.d));
      run(progs.decode, { uE: { tex: tex } }, S.write); S.swap();
      gl.deleteTexture(tex);
      t = st0.t || 0; nextSeed = t + Math.max(1, st0.ns || 5);
      return true;
    } catch (e) { return false; }
  }

  var qi = (matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 600) ? 2 : 0;
  (function () { var p = readState(); if (p && p.qi > qi && p.qi < 3) qi = p.qi; })();   // keep a quality the device already chose
  var simW, simH, S, V, PHI, aspect = 1, t = 0, nextSeed = 0, fade = 0, acc = 0, last = 0, raf = 0, ema = 16, frames = 0, slow = 0;
  var rnd = function (a, b) { return a + Math.random() * (b - a); };
  var tx = function () { return [1 / simW, 1 / simH]; };

  function size() {
    var r = cv.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    cv.width = Math.max(2, Math.round(r.width * dpr)); cv.height = Math.max(2, Math.round(r.height * dpr));
    return r.width / Math.max(1, r.height);
  }
  function splat(x, y, r, mul) { run(progs.splat, { uTarget: S.read, uPoint: [x, y], uRadius: r, uAspect: S.w / S.h, uMul: mul }, S.write); S.swap(); }
  function seed() { splat(Math.random(), ESF[0] - 1.15 * ESF[1] + rnd(-0.02, 0.02), 0.026, rnd(0.35, 0.6)); }
  function build() {
    free(S); free(V); free(PHI);
    aspect = size();
    var q = QUAL[qi];
    if (aspect >= 1) { simH = q.sim; simW = Math.round(q.sim * aspect); } else { simW = q.sim; simH = Math.round(q.sim / aspect); }
    var ds = Math.max(256, Math.min(q.dye, Math.min(cv.width, cv.height)));
    var dw = aspect >= 1 ? Math.round(ds * aspect) : ds, dh = aspect >= 1 ? ds : Math.round(ds / aspect);
    S = dbl(dw, dh, false); V = dbl(simW, simH, false); PHI = dbl(simW, simH, f32);
    if (!S.ok || !V.ok || !PHI.ok) return false;
    var md = new Float32Array(48);
    for (var i = 0; i < 16; i++) md.set([Math.floor(rnd(2, 18)), 0.012 * rnd(0.2, 1), rnd(0, 6.2832)], i * 3);
    if (!restored && restoreState()) { restored = true; return true; }
    run(progs.init, { uModes: md, uEsf: ESF }, S.write); S.swap();
    for (var j = 0; j < 3; j++) seed();
    t = 0; nextSeed = 5;
    return true;
  }
  function step() {
    var T = tx(), G = G_DRIVE * simH;
    for (var i = 0; i < QUAL[qi].it; i++) { run(progs.phi, { uPhi: PHI.read, uS: S.read, uT: T, uG: G, uNmin: ESF[2] }, PHI.write); PHI.swap(); }
    run(progs.exb, { uPhi: PHI.read, uT: T }, V.write); V.swap();
    run(progs.advect, { uVel: V.read, uSrc: S.read, uT: T, uDt: DT, uRate: 0.035, uEsf: ESF }, S.write); S.swap();
    if (t > nextSeed) { seed(); nextSeed = t + rnd(4, 9); }
    t += DT;
  }
  function theme() {
    var dark = document.documentElement.getAttribute('data-theme') === 'dark';
    var bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
    var m = /^#?([0-9a-f]{6})$/i.exec(bg), c = dark ? [12, 17, 28] : [246, 247, 251];
    if (m) { var n = parseInt(m[1], 16); c = [n >> 16 & 255, n >> 8 & 255, n & 255]; }
    return { dark: dark ? 1 : 0, bg: [c[0] / 255, c[1] / 255, c[2] / 255] };
  }
  var th = theme();
  new MutationObserver(function () { th = theme(); dirty = true; }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  var dirty = true, paused = false;
  function render() {
    run(progs.display, { uS: S.read, uST: [1 / S.w, 1 / S.h], uDark: th.dark, uFade: fade, uAspect: aspect, uTime: performance.now() / 1000, uBg: th.bg }, null);
  }
  var warm = reduce ? 600 : 150;              // develop bubbles before showing (reduced motion: a still frame)
  var shown = false;
  function reveal(instant) {
    if (shown) return; shown = true;
    st.transition = instant ? 'none' : 'opacity .6s ease'; st.opacity = '1';
    document.documentElement.classList.add('plasma-bg-on');
  }
  function loop(now) {
    raf = requestAnimationFrame(loop);
    var dtr = Math.min(0.1, (now - (last || now)) / 1000); last = now;
    if (warm > 0) { for (var i = 0; i < 25 && warm > 0; i++, warm--) step(); if (warm <= 0 && reduce) paused = true; return; }
    if (dtr > 0) ema += (dtr * 1000 - ema) * 0.05;
    if (++frames > 120 && ema > 28 && qi < QUAL.length - 1) { if (++slow > 60) { qi++; slow = 0; frames = 0; build(); } } else slow = 0;
    var f0 = fade; fade = Math.min(1, fade + dtr * 0.8);
    if (!paused) { acc = Math.min(acc + dtr, DT * 2); while (acc >= DT) { step(); acc -= DT; } }
    if (!paused || dirty || fade !== f0) { render(); dirty = false; }
    if (!shown) reveal(restored);
  }

  if (!build()) return;
  if (restored) { warm = 0; fade = 1; if (reduce) paused = true; }
  addEventListener('pagehide', saveState);
  document.addEventListener('visibilitychange', function () { if (document.hidden) saveState(); });

  addEventListener('pointerup', function (e) {
    var el = e.target;
    if (el && el.closest && el.closest('a,button,input,select,textarea,label,p,h1,h2,h3,h4,li,img,figure,pre,table,.card,.site-header,.site-footer')) return;
    var r = cv.getBoundingClientRect();
    splat((e.clientX - r.left) / r.width, 1 - (e.clientY - r.top) / r.height, 0.04, 0.1);
    dirty = true;
  });
  var rt = 0, lastW = innerWidth;
  addEventListener('resize', function () {
    clearTimeout(rt);
    rt = setTimeout(function () { var a = size(); if (innerWidth !== lastW || Math.abs(a - aspect) / aspect > 0.15) { lastW = innerWidth; build(); } dirty = true; }, 250);
  });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else if (!raf) { last = 0; raf = requestAnimationFrame(loop); }
  });
  cv.addEventListener('webglcontextlost', function (e) { e.preventDefault(); cancelAnimationFrame(raf); document.documentElement.classList.remove('plasma-bg-on'); st.opacity = '0'; });
  raf = requestAnimationFrame(loop);
})();
