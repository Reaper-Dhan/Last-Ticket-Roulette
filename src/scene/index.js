// Renderer, camera, post, picking. The contract's `createScene`.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { createWorld } from './world.js';
import { createFx, createTweens } from './fx.js';
import { createDirector } from './director.js';
import { themeOf } from '../themes.js';

const VERT = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';

// Everything after the scene is one pass: sharpen, bloom, grade, tone map, sRGB.
const finishUniforms = () => ({
  tScene: { value: null }, tBloom: { value: null }, uTexel: { value: new THREE.Vector2() }, uSharp: { value: 0 },
  uTime: { value: 0 }, uHush: { value: 0 }, uTint: { value: new THREE.Color() }, uTintA: { value: 0 },
  uFlash: { value: 0 }, uDrain: { value: 0 }, uBlood: { value: 0 }, uAspect: { value: 1 }, uSeed: { value: 0 },
  uCool: { value: new THREE.Vector3(1, 1, 1) }, uWarm: { value: new THREE.Vector3(1, 1, 1) },
});
const FINISH = `uniform sampler2D tScene, tBloom; uniform vec2 uTexel; uniform float uSharp,uTime,uHush,uTintA,uFlash,uDrain,uBlood,uAspect,uSeed; uniform vec3 uTint, uCool, uWarm; varying vec2 vUv;
  vec3 aces(vec3 v){
    const mat3 I=mat3(.59719,.07600,.02840, .35458,.90834,.13383, .04823,.01566,.83777);
    const mat3 O=mat3(1.60475,-.10208,-.00327, -.53108,1.10813,-.07276, -.07367,-.00605,1.07602);
    v=I*(v*1.15/.6);
    v=(v*(v+.0245786)-.000090537)/(v*(.983729*v+.4329510)+.238081);
    return clamp(O*v,0.,1.);
  }
  void main(){
    vec3 c=texture2D(tScene,vUv).rgb;
    if(uSharp>0.){ // wins back the edges a reduced render scale softens, without ringing
      vec3 n=texture2D(tScene,vUv+vec2(0.,uTexel.y)).rgb, s=texture2D(tScene,vUv-vec2(0.,uTexel.y)).rgb;
      vec3 e=texture2D(tScene,vUv+vec2(uTexel.x,0.)).rgb, w=texture2D(tScene,vUv-vec2(uTexel.x,0.)).rgb;
      vec3 lo=min(c,min(min(n,s),min(e,w))), hi=max(c,max(max(n,s),max(e,w)));
      c=clamp(c+(c*4.-n-s-e-w)*uSharp, lo, hi);
    }
    c=aces(c+texture2D(tBloom,vUv).rgb*.34);
    c=mix(c*12.92, 1.055*pow(c,vec3(1./2.4))-.055, step(vec3(.0031308),c));
    float d=length((vUv-.5)*vec2(1.05,1.));
    float h=min(uHush,1.);
    c*=1.-smoothstep(.36-h*.14,.9-h*.2,d)*(.55+h*.38);
    c*=1.-max(uHush-1.,0.)*.8;
    // cold shadows, warm highlights, a little more contrast
    float l=dot(c,vec3(.299,.587,.114));
    c*=mix(uCool, uWarm, smoothstep(.04,.45,l));
    c=mix(c, c*c*(3.-2.*c), .16);
    c=mix(c, vec3(dot(c,vec3(.299,.587,.114)))*vec3(.92,.98,1.06), uDrain*.6)*(1.-uDrain*.12);
    if(uBlood>.01){ // drops on the eye, thickest at the edges, running a little
      vec2 q=(vUv-.5)*vec2(uAspect,1.)+uSeed;
      float m=0., shine=0.;
      for(int i=0;i<3;i++){
        float s=i==0?3.2:i==1?8.:21.;
        vec2 g=q*s, cell=floor(g);
        for(int j=0;j<4;j++){
          vec2 id=cell+vec2(mod(float(j),2.),floor(float(j)*.5));
          vec3 r=fract(sin(vec3(dot(id,vec2(127.1,311.7)),dot(id,vec2(269.5,183.3)),dot(id,vec2(419.2,371.9))))*43758.5453);
          vec2 o=g-id-(r.xy-.5)*.7;
          float a=atan(o.y,o.x), wob=1.+.1*sin(a*3.+r.x*20.)+.06*sin(a*7.+r.y*20.);
          if(r.z>.6) o.x*=1.+1.6*smoothstep(0.,-.5,o.y), o.y*=o.y<0.?.62:1.; // some run
          float edge=smoothstep(.3,.72,d+(r.y-.5)*.1);
          float rad=.34*(fract(r.z*7.3)*.75+.25)*wob*step(1.-edge*.66*min(1.,uBlood*1.25),r.x);
          if(rad>.01){
            float e=length(o)/rad;
            m=max(m,(1.-smoothstep(.82,1.,e))*(.72+.28*smoothstep(.3,.95,e)));
            shine=max(shine,1.-smoothstep(0.,.16,length(o/rad-vec2(-.35,.4))));
          }
        }
      }
      float k=m*min(1.,uBlood*1.6);
      c=mix(c, vec3(.34,.012,.014)*(.3+1.1*dot(c,vec3(.34))), k*.94);
      c+=shine*k*vec3(.16,.07,.07);
      c*=mix(vec3(1.), vec3(.95,.45,.42), uBlood*smoothstep(.3,.8,d)*.7);
    }
    c+=uTint*uTintA*smoothstep(.2,.75,d);
    c+=vec3(1.,.72,.42)*uFlash*(1.-d*.6);
    float g=fract(sin(dot(gl_FragCoord.xy+fract(uTime)*61.7,vec2(12.9898,78.233)))*43758.5453);
    c+=(g-.5)*.022;
    gl_FragColor=vec4(c,1.);
  }`;

// Scene into a compact HDR target, a three-step bloom from quarter resolution, one finishing pass.
function createPost(renderer, scene, camera) {
  const hdr = (samples = 0, depth = false) => new THREE.WebGLRenderTarget(1, 1, {
    samples, depthBuffer: depth, format: THREE.RGBFormat, type: THREE.UnsignedInt101111Type,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
  });
  const main = hdr(2, true);
  const down = [hdr(), hdr(), hdr()], up = [hdr(), hdr()];
  const shader = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false });
  // thirteen-tap look of a tent filter in five bilinear fetches
  const blur = shader(`uniform sampler2D t, tAdd; uniform vec2 uTexel; uniform float uCut, uMix; varying vec2 vUv;
    void main(){
      vec3 c=texture2D(t,vUv).rgb*4.;
      for(int i=0;i<4;i++){ vec2 o=vec2(i<2?-1.:1., mod(float(i),2.)<1.?-1.:1.); c+=texture2D(t,vUv+o*uTexel).rgb; }
      c/=8.;
      if(uCut>0.){ float l=max(c.r,max(c.g,c.b)); c*=max(l-uCut,0.)/max(l,1e-4); c=min(c,vec3(6.)); }
      gl_FragColor=vec4(c+texture2D(tAdd,vUv).rgb*uMix,1.);
    }`, { t: { value: null }, tAdd: { value: null }, uTexel: { value: new THREE.Vector2() }, uCut: { value: 0 }, uMix: { value: 0 } });
  const finish = shader(FINISH, finishUniforms());
  const quad = new FullScreenQuad(finish);
  const size = new THREE.Vector2();

  function pass(from, to, { cut = 0, add = null, spread = 1 } = {}) {
    const u = blur.uniforms;
    u.t.value = from.texture;
    u.tAdd.value = (add ?? from).texture;
    u.uMix.value = add ? 1 : 0;
    u.uCut.value = cut;
    u.uTexel.value.set(spread / from.width, spread / from.height);
    quad.material = blur;
    renderer.setRenderTarget(to);
    quad.render(renderer);
  }

  return {
    uniforms: finish.uniforms,
    resize(scale) {
      renderer.getDrawingBufferSize(size);
      const w = Math.max(1, Math.round(size.x * scale)), h = Math.max(1, Math.round(size.y * scale));
      main.setSize(w, h);
      const fw = Math.max(4, size.x >> 2), fh = Math.max(4, size.y >> 2);
      down.forEach((t, i) => t.setSize(fw >> i || 1, fh >> i || 1));
      up.forEach((t, i) => t.setSize(fw >> i || 1, fh >> i || 1));
      finish.uniforms.uTexel.value.set(1 / w, 1 / h);
      finish.uniforms.uSharp.value = scale < 0.999 ? Math.min(0.28, 0.1 + (1 - scale) * 0.6) : 0;
    },
    render() {
      renderer.setRenderTarget(main);
      renderer.render(scene, camera);
      pass(main, down[0], { cut: 0.82 });
      pass(down[0], down[1]);
      pass(down[1], down[2]);
      pass(down[2], up[1], { add: down[1], spread: 0.75 });
      pass(up[1], up[0], { add: down[0], spread: 0.75 });
      finish.uniforms.tScene.value = main.texture;
      finish.uniforms.tBloom.value = up[0].texture;
      quad.material = finish;
      renderer.setRenderTarget(null);
      quad.render(renderer);
    },
    dispose() {
      [main, ...down, ...up].forEach((t) => t.dispose());
      blur.dispose(); finish.dispose(); quad.dispose();
    },
  };
}

// A dim little room for brass and gun steel to reflect.
function environment(renderer, theme) {
  const env = new THREE.Scene();
  env.background = new THREE.Color(0x0d0c10);
  const card = (color, k, w, h, x, y, z) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    env.add(m);
  };
  card(0xffc070, 7, 0.9, 0.9, -1.2, 2.6, 0.4); // the lamp
  card(0xffa050, 1.2, 5, 1.6, 0, 3.4, 0);        // its bounce off the ceiling
  for (const x of [-4, 4]) for (const z of [-3, -1, 1, 3]) card(theme.envWindow, x > 0 ? 2.2 : 1.3, 1.3, 1.5, x, 0.7, z); // moonlit windows
  for (const x of [-3.6, 3.6]) for (const z of [-2, 2]) card(theme.view === 'winter' ? 0xff3a28 : theme.sconce, 5, 0.25, 0.25, x, 1.6, z); // emergency lamps
  card(theme.accent, 1.2, 3, 0.8, 0, 1, -5);
  card(0x6a4a36, 0.9, 7, 3, 0, 0.5, 5);
  card(0x3a2018, 0.6, 8, 8, 0, -3, 0);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(env, 0.04);
  pmrem.dispose();
  env.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
  return target;
}

/** `from` is the scene this one takes over from: same canvas, same quality. It stays on screen until the first
 *  frame here is drawn, and nearly every shader is shared, so a change of theme is quick. */
export async function createScene(canvas, { onPick, onHover, onCue, onFrame, quality = 'high', theme: themeId = 'winter', from = null } = {}) {
  const theme = themeOf(themeId);
  const high = quality !== 'low';
  from?.halt();
  const renderer = from?.renderer ?? new THREE.WebGLRenderer({ canvas, antialias: !high, // the HDR target does its own MSAA
     powerPreference: 'high-performance' });
  // reading every shader's log back holds the page up for half a second; add ?shaders when writing one
  renderer.debug.checkShaderErrors = /[?&]shaders\b/.test(location.search);
  // Render scale drops on GPUs that cannot hold a smooth frame rate at full resolution.
  const MIN_SCALE = 0.6;
  let renderScale = 1;
  // the canvas stays at native resolution; only the scene behind it is scaled
  const pixelRatio = () => (high ? Math.min(window.devicePixelRatio || 1, 1.5) : renderScale);
  renderer.setPixelRatio(pixelRatio());
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = high;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.info.autoReset = false;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 40);
  const env = environment(renderer, theme);
  scene.environment = env.texture;
  scene.environmentIntensity = 0.55;
  const tweens = createTweens();
  const fx = createFx(scene, tweens, theme.shaken);
  const world = createWorld({ scene, quality: high ? 'high' : 'low', glowMap: fx.glow, theme });

  const post = high ? createPost(renderer, scene, camera) : null;
  const finish = post ? { uniforms: post.uniforms } : null;
  finish?.uniforms.uCool.value.set(...theme.cool);
  finish?.uniforms.uWarm.value.set(...theme.warm);

  // ---------- camera ----------
  let mode = 'title', reduced = false, portrait = 0;
  const base = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 50 };
  const cur = { pos: new THREE.Vector3(), look: new THREE.Vector3() };
  const shake = { amount: 0 };
  let push = 0, snap = true, titleStart = performance.now();
  let flashAt = -1e9, screenFlash = 0, watching = false, crowd = 0;
  let turnTo = null, turnK = 0, outside = null;
  const rig = {
    shake(s) { shake.amount = Math.max(shake.amount, reduced ? 0 : s); },
    push(k) { push = reduced ? 0 : k; },
    tint(color, a) {
      if (!finish) return;
      finish.uniforms.uTint.value.set(color);
      finish.uniforms.uTintA.value = Math.max(finish.uniforms.uTintA.value, a * (reduced ? 0.12 : 0.26));
    },
    vignette(k) { if (finish) finish.uniforms.uHush.value = k; },
    // blood in your eyes; it clears by itself unless you are down
    blood(k, now = false) {
      if (!finish) return;
      const u = finish.uniforms;
      if (k) { u.uSeed.value = Math.floor(Math.random() * 40) * 3.7; u.uBlood.value = Math.max(u.uBlood.value, k); } else if (now) u.uBlood.value = 0;
    },
    // the camera leaves your seat and looks at it from `pos`; null brings it back
    outside(pos, look) {
      if (!pos && !outside) return;
      outside = pos ? { pos, look, since: time } : null;
      snap = true; // a cut, not a move
    },
    // Photosensitivity: flashes are dim, never closer than half a second, none with reduced motion.
    flash(k) {
      const now = performance.now();
      if (reduced) return 0.12;
      if (now - flashAt < 500) return 0.2;
      flashAt = now;
      screenFlash = Math.min(0.22, 0.2 * k);
      return Math.min(1, k);
    },
    spectate(on) { watching = !!on; },
    // look partly toward a point (or back to the table with null)
    turn(point, k = 0.5) { turnTo = point ? point.clone() : null; turnK = reduced ? k * 0.4 : k; },
    // a point straight ahead on the resting line of sight
    ahead: (d) => cur.look.clone().sub(cur.pos).setLength(d).add(camera.position),
    camera: () => camera.position,
    local: (v) => (camera.updateMatrixWorld(), camera.localToWorld(v)),
  };
  const director = createDirector({ scene, world, fx, tweens, rig, onCue });

  const lerp = THREE.MathUtils.lerp;
  function frameBase() {
    const aspect = camera.aspect;
    portrait = THREE.MathUtils.clamp((1.3 - aspect) / (1.3 - 0.46), 0, 1);
    // tall screens look down from higher up, with a wider lens
    base.pos.set(0, lerp(1.6, 2.44, portrait), lerp(1.45, 1.6, portrait));
    base.look.set(0, lerp(1.04, 0.92, portrait), lerp(-0.34, -0.24, portrait));
    base.fov = lerp(49, 72, portrait);
    if (aspect < 0.46) base.fov = 2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(36)) * (0.46 / aspect)));
    if (aspect > 1.3 && aspect < 1.77) base.fov += (1.77 - aspect) * 12;
    // four at the table: stand a little further back so the side seats are whole
    if (crowd) {
      base.pos.y += lerp(0.14, 0.12, portrait); base.pos.z += lerp(0.22, 0.1, portrait);
      base.fov += lerp(3, 3, portrait);
    }
    // the bigger the table, the further back
    if (crowd > 4) { base.pos.y += lerp(0.16, 0.22, portrait); base.pos.z += lerp(0.24, 0.42, portrait); base.fov += 2; }
    if (crowd > 6) { base.pos.y += lerp(0.12, 0.06, portrait); base.pos.z += lerp(0.14, 0.12, portrait); base.look.y -= lerp(0.03, 0, portrait); base.look.z += lerp(0.06, 0, portrait); }
    director.setPortrait(portrait);
  }

  function cameraTarget(t) {
    const pos = base.pos.clone(), look = base.look.clone();
    let fov = base.fov;
    if (mode === 'title') {
      // a slow walk down the car toward the table, and back
      const s = (performance.now() - titleStart) / 1000;
      const a = reduced ? 0.55 : 0.5 - 0.5 * Math.cos(s * 0.11);
      pos.set(lerp(0.42, 0.2, a), lerp(1.75, 1.55, a) + portrait * 0.5, lerp(3.2, 1.9, a) + portrait * 0.3);
      look.set(-0.05, lerp(1.15, 1.1, a) - portrait * 0.15, -1.0);
      fov = lerp(48, 68, portrait);
    } else if (mode === 'win') {
      // turn to the window: the platform, and first light
      pos.set(-0.3, 1.55, 1.15);
      look.set(1.1, 1.32, -0.75);
      fov += 4;
    } else if (mode === 'lose') {
      pos.y -= 0.06;
      look.y += 0.18; look.z -= 0.2;
      fov -= 4;
    }
    if (outside && (mode === 'play' || mode === 'lose')) {
      // a slow drift in toward the body
      const s = reduced ? 0 : 1 - Math.exp(-(t - outside.since) / 5);
      pos.copy(outside.pos).lerp(outside.look, s * 0.2);
      pos.x -= s * 0.22 * Math.sign(outside.pos.x);
      look.copy(outside.look);
      look.y -= s * 0.12;
      return { pos, look, fov: lerp(50, 66, portrait) };
    }
    if (!reduced && mode !== 'title') {
      pos.x += Math.sin(t * 0.31) * 0.01;
      pos.y += Math.sin(t * 0.47) * 0.006;
    }
    // watching over your own shoulders
    if (watching && mode !== 'title' && mode !== 'win') { pos.y += 0.42; pos.z += 0.42; look.y += 0.02; }
    if (turnTo && mode === 'play') look.lerp(turnTo, turnK);
    pos.lerp(look, push * 0.06);
    fov -= push * 5; // the world narrows
    return { pos, look, fov };
  }

  const view = { w: 1, h: 1, top: 0 }; // the canvas on the page, in CSS pixels
  function resize() {
    const w = canvas.clientWidth || canvas.parentElement?.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || canvas.parentElement?.clientHeight || window.innerHeight;
    view.w = w; view.h = h; view.top = canvas.offsetTop || 0;
    renderer.setPixelRatio(pixelRatio());
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    frameBase();
    camera.updateProjectionMatrix();
    const pr = renderer.getPixelRatio();
    post?.resize(renderScale);
  }

  // ---------- loop ----------
  let raf = 0, last = performance.now(), time = 0, disposed = false;
  let slowSum = 0, slowCount = -40; // skip the first frames: shaders are still compiling
  let ceiling = 1, smoothRuns = 0, frameNo = 0;
  // Where the browser can time the GPU, a slow frame only costs resolution if the GPU is what was slow;
  // a busy processor gains nothing from a blurrier picture.
  const gl = renderer.getContext();
  const timer = gl.getExtension?.('EXT_disjoint_timer_query_webgl2');
  let query = null, waiting = null, gpuMs = 0;
  function timeGpu(draw) {
    if (!timer) return draw();
    if (waiting && gl.getQueryParameter(waiting, gl.QUERY_RESULT_AVAILABLE)) {
      const ms = gl.getQueryParameter(waiting, gl.QUERY_RESULT) / 1e6;
      // the first frames are compiling shaders and would poison the average
      if (frameNo > 20 && !gl.getParameter(timer.GPU_DISJOINT_EXT)) gpuMs = gpuMs ? gpuMs * 0.9 + ms * 0.1 : ms;
      gl.deleteQuery(waiting);
      waiting = null;
    }
    if (waiting) return draw();
    query = gl.createQuery();
    gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
    draw();
    gl.endQuery(timer.TIME_ELAPSED_EXT);
    waiting = query;
  }
  function adapt(rawDt) {
    if (rawDt > 0.5) return; // a stall or tab switch, not a slow GPU
    if (++slowCount <= 0) return;
    slowSum += rawDt;
    if (slowCount < 24) return;
    const avg = slowSum / slowCount;
    slowSum = 0;
    slowCount = -4;
    if (avg > 1 / 48 && renderScale > MIN_SCALE && !(timer && gpuMs < 14)) {
      // pixel cost goes with the square of the scale
      smoothRuns = 0;
      ceiling = renderScale * 0.97;
      renderScale = Math.max(MIN_SCALE, renderScale * Math.max(0.75, Math.min(0.92, Math.sqrt(1 / 55 / avg))));
      resize();
    } else if ((avg < 1 / 57 || (gpuMs && gpuMs < 11)) && renderScale < (gpuMs && gpuMs < 11 ? (ceiling = 1) : ceiling)) {
      // a hitch should not leave the picture soft for good
      if (++smoothRuns >= 6) {
        smoothRuns = 0;
        renderScale = Math.min(ceiling, renderScale * 1.1);
        resize();
      }
    } else smoothRuns = 0;
  }
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const rawDt = Math.max(0, (now - last) / 1000);
    adapt(rawDt);
    const dt = Math.min(0.1, rawDt);
    last = now;
    time += dt;
    tweens.update();
    // the shadow map at half rate is indistinguishable and much cheaper
    renderer.shadowMap.needsUpdate = (frameNo++ & 1) === 0;
    director.update(dt, time);
    world.update(dt, time, reduced);

    const damp = (a, b, rate) => a + (b - a) * Math.min(1, dt * rate);
    const m = world.mood;
    m.dawn = damp(m.dawn, mode === 'win' ? 1 : 0, 0.8);
    // linear, so the lamps go out one at a time at a steady, dreadful pace
    m.lose = mode === 'lose' ? Math.min(1, m.lose + dt / 6.5) : damp(m.lose, 0, 3);

    const goal = cameraTarget(time);
    const k = snap ? 1 : Math.min(1, dt * (mode === 'title' ? 1.4 : 2.6));
    snap = false;
    cur.pos.lerp(goal.pos, k);
    cur.look.lerp(goal.look, k);
    camera.position.copy(cur.pos);
    camera.position.x += world.sway.x;
    camera.position.y += world.sway.y;
    if (shake.amount > 0.005) {
      camera.position.x += Math.sin(time * 47) * shake.amount * 0.014;
      camera.position.y += Math.cos(time * 39) * shake.amount * 0.011 - shake.amount * 0.008;
      shake.amount *= Math.exp(-dt * 5.5);
    }
    camera.lookAt(cur.look);
    camera.rotateZ(world.sway.roll);
    if (Math.abs(camera.fov - goal.fov) > 0.01) {
      camera.fov = lerp(camera.fov, goal.fov, k);
      camera.updateProjectionMatrix();
    }
    const pointScale = (renderer.domElement.height / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    world.setPointScale(pointScale);
    if (onFrame && mode === 'play') {
      camera.updateMatrixWorld();
      const points = director.crowns(camera, view.w, view.h);
      for (const p of Object.values(points)) p.y += view.top;
      onFrame(points, director.busy() || !!outside); // no name plates over your own death
    }

    if (post) {
      finish.uniforms.uTime.value = time;
      finish.uniforms.uTintA.value *= Math.exp(-dt * 3.2);
      finish.uniforms.uAspect.value = camera.aspect;
      finish.uniforms.uBlood.value = Math.max(0, finish.uniforms.uBlood.value - dt * 0.13);
      screenFlash *= Math.exp(-dt * 14);
      finish.uniforms.uFlash.value = screenFlash;
      renderer.info.reset();
      finish.uniforms.uDrain.value += ((watching && mode === 'play' ? 1 : 0) - finish.uniforms.uDrain.value) * Math.min(1, dt * 1.5);
      timeGpu(() => post.render());
    } else { renderer.info.reset(); renderer.render(scene, camera); }
    if (from) { from.release(); from = null; }
  }
  const start = () => { if (!raf && !disposed) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  const onVisibility = () => {
    if (document.hidden) { stop(); tweens.update(); } else start();
  };
  // Nothing animates in a hidden tab, so finish pending tweens as they come.
  const hiddenPump = setInterval(() => { if (document.hidden) tweens.update(); }, 250);

  // ---------- picking ----------
  let interactive = false;
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  let downAt = null;
  function pickAt(e) {
    if (!interactive) return null;
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    // generous volumes overlap, so take the one the pointer is most nearly centred on
    const off = (m) => ray.ray.distanceSqToPoint(m.position);
    return ray.intersectObjects(director.pickables(), false).map((h) => h.object).sort((a, b) => off(a) - off(b))[0] ?? null;
  }
  function hover(mesh, e) {
    director.setHover(mesh);
    canvas.style.cursor = mesh ? 'pointer' : '';
    onHover?.(mesh ? { ...mesh.userData.target } : null, { x: e?.clientX ?? 0, y: e?.clientY ?? 0 });
  }
  let hadHover = false;
  const move = (e) => {
    const mesh = pickAt(e);
    if (mesh || hadHover) hover(mesh, e);
    hadHover = !!mesh;
  };
  const down = (e) => { downAt = { x: e.clientX, y: e.clientY }; move(e); };
  const up = (e) => {
    const d = downAt;
    downAt = null;
    if (!d || e.button > 0 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 14) return;
    const mesh = pickAt(e);
    if (mesh) onPick?.({ ...mesh.userData.target });
    if (e.pointerType === 'touch') { hover(null, e); hadHover = false; }
  };
  const leave = (e) => { if (e.pointerType !== 'touch' && hadHover) { hover(null, e); hadHover = false; } };
  const cancel = () => { downAt = null; if (hadHover) { hover(null); hadHover = false; } };
  const listeners = { pointermove: move, pointerdown: down, pointerup: up, pointerleave: leave, pointercancel: cancel };
  for (const [name, fn] of Object.entries(listeners)) canvas.addEventListener(name, fn);
  canvas.style.touchAction = 'none';

  const observer = new ResizeObserver(() => resize());
  observer.observe(canvas);
  document.addEventListener('visibilitychange', onVisibility);
  resize();
  if (!document.hidden) start();

  /** Stops the scene but leaves everything on the GPU. */
  function halt() {
    disposed = true;
    stop();
    clearInterval(hiddenPump);
    tweens.cancelAll();
    observer.disconnect();
    document.removeEventListener('visibilitychange', onVisibility);
    for (const [name, fn] of Object.entries(listeners)) canvas.removeEventListener(name, fn);
  }
  /** Frees what only this scene used. The people are kept: every scene seats the same ones. */
  function release() {
    from?.release(); // replaced before its own first frame
    from = null;
    fx.dispose();
    const mats = new Set();
    scene.traverse((o) => {
      if (!o.geometry?.userData.shared) o.geometry?.dispose();
      for (const m of [o.material].flat()) if (m && !m.userData.shared) mats.add(m);
      if (o.isInstancedMesh) o.dispose();
      o.skeleton?.dispose();
      o.shadow?.dispose?.();
    });
    for (const m of mats) {
      for (const v of [...Object.values(m), ...Object.values(m.uniforms ?? {}).map((u) => u?.value)]) if (v?.isTexture) v.dispose();
      m.dispose();
    }
    post?.dispose();
    env.dispose();
  }

  return {
    renderer, halt, release,
    cues: true, // onCue('aim' | 'fire') is called, so the UI need not guess the timing
    setSeats(seats) {
      crowd = seats?.mode === 'last' ? seats.seats?.length ?? 4 : 0;
      frameBase();
      director.setSeats(seats);
    },
    /** A table with these seats may follow: start fetching who sits there. */
    expect(mode, seats) { director.expect(mode, seats); },
    sync(view) { director.sync(view); },
    play(event, view) { return director.play(event, view); },
    consider(seat) { director.consider(seat); },
    setInteractive(b) {
      interactive = !!b;
      if (!interactive && hadHover) { hover(null); hadHover = false; }
    },
    /** Story hook: 'angry' shows red, 'calm' green. */
    setLamp(mood) { director.setLamp(mood); },
    setMode(m) {
      if (m === 'title' && mode !== 'title') titleStart = performance.now();
      mode = m;
      director.setMode(m);
    },
    setBlood(on) { director.setBlood(!!on); },
    setReducedMotion(b) { reduced = !!b; director.setReducedMotion(reduced); },
    resize,
    dispose() {
      halt();
      release();
      renderer.dispose();
      renderer.forceContextLoss(); // browsers allow only about 16 contexts
    },
    // for tooling: screen position of a pick target
    debug: {
      renderScale: () => renderScale,
      gpuMs: () => +gpuMs.toFixed(1),
      setScale(v) { renderScale = v; slowCount = -1e9; resize(); }, // fixes the scale, for measuring
      snapshot: () => director.snapshot(),
      info: () => ({ ...renderer.info.render }),
      aim: () => director.aim(),
      cast: () => director.cast(),
      project(target) {
        const m = director.pickables().find((o) => Object.entries(target).every(([key, val]) => o.userData.target[key] === val));
        if (!m) return null;
        const p = m.position.clone().project(camera);
        const r = canvas.getBoundingClientRect();
        return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
      },
    },
  };
}
