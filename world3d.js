/* ============================================================================
   THE LAST ROOM - world3d.js
   Vanilla WebGL first-person 3D world bridged onto the existing 2D story.
   No external libraries. No backend. file:// safe.

   Spatial convention: Y is up. World forward is -Z.
     yaw 0  -> camera forward (0, 0, -1)
     yaw +  -> turn right (toward +X / east)
     right  -> (cos(yaw), 0, sin(yaw))
   Rooms are axis-aligned boxes. Doors teleport through the existing goTo()
   bridge so every story/puzzle/ending transition stays authoritative.

   Graceful fallback: if WebGL is unavailable, disabled, or fails to create a
   context, this module does nothing and the untouched 2D story UI runs.
   ========================================================================== */
(function () {
  "use strict";

  /* --- Capability check (leave the existing 2D story untouched on failure) --- */
  function webglAvailable() {
    try {
      var probe = document.createElement("canvas");
      return !!(probe.getContext("webgl") || probe.getContext("experimental-webgl"));
    } catch (e) {
      return false;
    }
  }
  if (!webglAvailable()) { return; }

  var bridge = window.LastRoomBridge;
  if (!bridge) { return; }

  /* ==========================================================================
     Minimal 3D math (column-major mat4 + vec3 helpers)
     ======================================================================== */
  function sub3(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function cross3(a, b) {
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0]
    ];
  }
  function dot3(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function len3(a) { return Math.sqrt(dot3(a, a)); }
  function norm3(a) {
    var l = len3(a) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  }

  function perspective(fovyRad, aspect, near, far) {
    var f = 1.0 / Math.tan(fovyRad / 2);
    var nf = 1.0 / (near - far);
    return new Float32Array([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (far + near) * nf, -1,
      0, 0, 2 * far * near * nf, 0
    ]);
  }

  function lookAt(eye, center, up) {
    var f = norm3(sub3(center, eye));
    var s = norm3(cross3(f, up));
    var u = cross3(s, f);
    return new Float32Array([
      s[0], s[1], s[2], 0,
      u[0], u[1], u[2], 0,
      -f[0], -f[1], -f[2], 0,
      -dot3(s, eye), -dot3(u, eye), dot3(f, eye), 1
    ]);
  }

  // Model = translation * rotation * scale (column-major mat4).
  function matT(x, y, z) {
    return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
  }
  function matS(sx, sy, sz) {
    return new Float32Array([sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, sz, 0, 0, 0, 0, 1]);
  }
  function matRx(a) {
    var c = Math.cos(a), s = Math.sin(a);
    return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]);
  }
  function matRy(a) {
    var c = Math.cos(a), s = Math.sin(a);
    return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]);
  }
  function matRz(a) {
    var c = Math.cos(a), s = Math.sin(a);
    return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  }
  function mul4(a, b) {
    var o = new Float32Array(16);
    for (var c = 0; c < 4; c++) {
      for (var r = 0; r < 4; r++) {
        o[c * 4 + r] =
          a[0 * 4 + r] * b[c * 4 + 0] +
          a[1 * 4 + r] * b[c * 4 + 1] +
          a[2 * 4 + r] * b[c * 4 + 2] +
          a[3 * 4 + r] * b[c * 4 + 3];
      }
    }
    return o;
  }
  function modelMatrix(x, y, z, sx, sy, sz, rx, ry, rz) {
    var s = matS(sx, sy, sz);
    var r = mul4(matRz(rz || 0), mul4(matRy(ry || 0), matRx(rx || 0)));
    var rs = mul4(r, s);
    return mul4(matT(x, y, z), rs);
  }

  /* ==========================================================================
     Shaders
     ======================================================================== */
  var VERT = [
    "attribute vec3 aPos;",
    "attribute vec3 aNormal;",
    "uniform mat4 uProj;",
    "uniform mat4 uView;",
    "uniform mat4 uModel;",
    "varying vec3 vNormal;",
    "varying vec3 vWorldPos;",
    "void main() {",
    "  vec4 wp = uModel * vec4(aPos, 1.0);",
    "  vWorldPos = wp.xyz;",
    "  vNormal = mat3(uModel) * aNormal;",
    "  gl_Position = uProj * uView * wp;",
    "}"
  ].join("\n");

  var FRAG = [
    "precision mediump float;",
    "varying vec3 vNormal;",
    "varying vec3 vWorldPos;",
    "uniform vec3 uColor;",
    "uniform vec3 uLightDir;",
    "uniform vec3 uLightColor;",
    "uniform vec3 uFillDir;",
    "uniform vec3 uFillColor;",
    "uniform vec3 uCameraPos;",
    "uniform vec3 uAmbient;",
    "uniform vec3 uFogColor;",
    "uniform float uFogNear;",
    "uniform float uFogFar;",
    "uniform float uUnlit;",
    "void main() {",
    "  if (uUnlit > 0.5) { gl_FragColor = vec4(uColor, 1.0); return; }",
    "  vec3 n = normalize(vNormal);",
    "  vec3 l = normalize(uLightDir);",
    "  float diff = max(dot(n, l), 0.0);",
    "  float fill = max(dot(n, normalize(uFillDir)), 0.0);",
    "  vec3 col = uColor * (uAmbient + uLightColor * diff + uFillColor * fill);",
    "  float dist = distance(vWorldPos, uCameraPos);",
    "  float fog = smoothstep(uFogNear, uFogFar, dist);",
    "  col = mix(col, uFogColor, fog);",
    "  gl_FragColor = vec4(col, 1.0);",
    "}"
  ].join("\n");

  /* ==========================================================================
     Unit cube mesh (24 vertices, per-face normals)
     ======================================================================== */
  function buildCubeMesh(gl) {
    var faces = [
      { n: [1, 0, 0], p: [[0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [0.5, 0.5, 0.5], [0.5, -0.5, 0.5]] },
      { n: [-1, 0, 0], p: [[-0.5, -0.5, 0.5], [-0.5, 0.5, 0.5], [-0.5, 0.5, -0.5], [-0.5, -0.5, -0.5]] },
      { n: [0, 1, 0], p: [[-0.5, 0.5, -0.5], [0.5, 0.5, -0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]] },
      { n: [0, -1, 0], p: [[-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, -0.5, -0.5], [-0.5, -0.5, -0.5]] },
      { n: [0, 0, 1], p: [[-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]] },
      { n: [0, 0, -1], p: [[0.5, -0.5, -0.5], [-0.5, -0.5, -0.5], [-0.5, 0.5, -0.5], [0.5, 0.5, -0.5]] }
    ];
    var pos = [];
    var nrm = [];
    var idx = [];
    for (var f = 0; f < faces.length; f++) {
      var base = pos.length / 3;
      for (var v = 0; v < 4; v++) {
        pos.push(faces[f].p[v][0], faces[f].p[v][1], faces[f].p[v][2]);
        nrm.push(faces[f].n[0], faces[f].n[1], faces[f].n[2]);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }

    var vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pos), gl.STATIC_DRAW);

    var nbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, nbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(nrm), gl.STATIC_DRAW);

    var ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);

    return { vbo: vbo, nbo: nbo, ibo: ibo, count: idx.length };
  }

  /* ==========================================================================
     Unit cylinder mesh (Y axis, radius 1, height 1) for turned legs, poles,
     cushions, bottles and other rounded forms.
     ======================================================================== */
  function buildCylinderMesh(gl, segments) {
    segments = segments || 14;
    var pos = [];
    var nrm = [];
    var idx = [];
    var i, a, x, z;

    for (i = 0; i <= segments; i++) {
      a = (i % segments) / segments * Math.PI * 2;
      x = Math.cos(a);
      z = Math.sin(a);
      pos.push(x, 0.5, z); nrm.push(x, 0, z);
      pos.push(x, -0.5, z); nrm.push(x, 0, z);
    }

    var topCenter = pos.length / 3;
    pos.push(0, 0.5, 0); nrm.push(0, 1, 0);
    for (i = 0; i < segments; i++) {
      a = i / segments * Math.PI * 2;
      pos.push(Math.cos(a), 0.5, Math.sin(a)); nrm.push(0, 1, 0);
    }

    var botCenter = pos.length / 3;
    pos.push(0, -0.5, 0); nrm.push(0, -1, 0);
    for (i = 0; i < segments; i++) {
      a = i / segments * Math.PI * 2;
      pos.push(Math.cos(a), -0.5, Math.sin(a)); nrm.push(0, -1, 0);
    }

    for (i = 0; i < segments; i++) {
      var t0 = i * 2, b0 = i * 2 + 1, t1 = (i + 1) * 2, b1 = (i + 1) * 2 + 1;
      idx.push(t0, b0, b1, t0, b1, t1);
    }
    for (i = 0; i < segments; i++) {
      var a0 = topCenter + 1 + i, a1 = topCenter + 1 + ((i + 1) % segments);
      idx.push(topCenter, a1, a0);
    }
    for (i = 0; i < segments; i++) {
      var d0 = botCenter + 1 + i, d1 = botCenter + 1 + ((i + 1) % segments);
      idx.push(botCenter, d0, d1);
    }

    var vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pos), gl.STATIC_DRAW);

    var nbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, nbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(nrm), gl.STATIC_DRAW);

    var ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);

    return { vbo: vbo, nbo: nbo, ibo: ibo, count: idx.length };
  }

  /* ==========================================================================
     Shared state and constants
     ======================================================================== */
  var EYE = 1.62;
  var PLAYER_RADIUS = 0.35;
  var INTERACT_RANGE = 2.9;
  var WALK_SPEED = 2.6;

  var COL = {
    // Plaster and wallpaper (warm vs cool walls)
    wall: [0.2, 0.17, 0.14],
    wallBlue: [0.115, 0.125, 0.15],
    wallpaper: [0.14, 0.115, 0.105],
    wallDim: [0.075, 0.075, 0.08],
    wallFinal: [0.045, 0.05, 0.065],
    plasterWarm: [0.235, 0.195, 0.155],
    plasterCool: [0.165, 0.175, 0.195],
    wallpaperSage: [0.14, 0.16, 0.13],
    wallpaperMauve: [0.19, 0.13, 0.14],
    // Woodwork: skirting, rails, wainscot, crown
    wainscot: [0.13, 0.09, 0.06],
    chairRail: [0.11, 0.075, 0.05],
    baseboard: [0.09, 0.06, 0.045],
    crown: [0.1, 0.07, 0.05],
    // Floors
    floor: [0.135, 0.095, 0.062],
    floorWarm: [0.14, 0.1, 0.062],
    floorCool: [0.09, 0.095, 0.105],
    floorFinal: [0.05, 0.05, 0.06],
    plank: [0.1, 0.068, 0.046],
    plankLight: [0.125, 0.085, 0.056],
    ceiling: [0.06, 0.055, 0.058],
    // Doors and wood furniture
    door: [0.22, 0.15, 0.095],
    doorDark: [0.125, 0.082, 0.055],
    doorPanel: [0.19, 0.13, 0.085],
    iron: [0.09, 0.075, 0.075],
    ironRust: [0.15, 0.09, 0.07],
    brass: [0.45, 0.32, 0.15],
    brassBright: [0.62, 0.46, 0.22],
    brassDim: [0.28, 0.2, 0.1],
    // Aged / accent metal, glass, ceramic
    glass: [0.34, 0.44, 0.55],
    glassFrost: [0.42, 0.5, 0.58],
    ceramic: [0.62, 0.6, 0.56],
    ceramicBlue: [0.3, 0.38, 0.5],
    marble: [0.52, 0.5, 0.52],
    marbleVein: [0.42, 0.42, 0.46],
    // Paper, frames and art
    paper: [0.72, 0.68, 0.58],
    paperOld: [0.62, 0.55, 0.45],
    frame: [0.075, 0.052, 0.037],
    frameBlack: [0.05, 0.045, 0.04],
    frameGold: [0.32, 0.23, 0.1],
    redDim: [0.16, 0.07, 0.08],
    // Warm and cold light emitters
    warm: [0.85, 0.68, 0.42],
    warmDim: [0.5, 0.38, 0.24],
    bulbWarm: [1.0, 0.84, 0.5],
    shadeWarm: [0.56, 0.44, 0.24],
    poolWarm: [0.34, 0.26, 0.15],
    moon: [0.36, 0.45, 0.54],
    moonSoft: [0.28, 0.35, 0.44],
    moonBeam: [0.26, 0.33, 0.42],
    poolMoon: [0.22, 0.26, 0.33],
    // Wood tones
    bed: [0.16, 0.15, 0.16],
    wood: [0.19, 0.125, 0.078],
    woodWarm: [0.27, 0.165, 0.09],
    woodMid: [0.2, 0.125, 0.075],
    woodRose: [0.17, 0.09, 0.07],
    woodDark: [0.105, 0.072, 0.048],
    dark: [0.04, 0.04, 0.05],
    ash: [0.13, 0.12, 0.12],
    // Fabric: bedding, upholstery, curtains
    sheet: [0.62, 0.6, 0.56],
    blanket: [0.33, 0.19, 0.15],
    pillow: [0.75, 0.72, 0.64],
    curtain: [0.24, 0.17, 0.14],
    curtainDeep: [0.15, 0.1, 0.085],
    curtainTop: [0.16, 0.11, 0.09],
    sofa: [0.2, 0.14, 0.11],
    velvet: [0.2, 0.11, 0.1],
    velvetBurgundy: [0.26, 0.08, 0.09],
    linen: [0.66, 0.63, 0.57],
    linenCool: [0.56, 0.58, 0.62],
    wool: [0.3, 0.28, 0.26],
    duvet: [0.5, 0.45, 0.4],
    // Rugs and carpet
    rugRed: [0.22, 0.095, 0.095],
    rugGold: [0.3, 0.21, 0.1],
    rugBlue: [0.13, 0.15, 0.19],
    rugWine: [0.2, 0.07, 0.08],
    rugBurgundy: [0.15, 0.05, 0.06],
    rugIvory: [0.72, 0.67, 0.57],
    rugSlate: [0.12, 0.13, 0.17],
    // Lamps
    lampGlow: [0.6, 0.42, 0.24],
    lampPool: [0.34, 0.26, 0.16],
    lampShade: [0.4, 0.31, 0.2],
    lampBase: [0.18, 0.12, 0.07],
    lampBrass: [0.32, 0.22, 0.11],
    bulb: [0.85, 0.7, 0.42],
    // Books
    book: [0.26, 0.17, 0.13],
    bookBlue: [0.12, 0.15, 0.2],
    bookRed: [0.22, 0.1, 0.1],
    bookGreen: [0.1, 0.15, 0.12],
    bookTan: [0.3, 0.24, 0.16],
    bookCream: [0.72, 0.66, 0.5]
  };

  var BOOK_COLORS = [COL.book, COL.bookBlue, COL.bookRed, COL.bookGreen, COL.book, COL.bookBlue, COL.bookRed];
  function bookColor(i) {
    return BOOK_COLORS[((i % BOOK_COLORS.length) + BOOK_COLORS.length) % BOOK_COLORS.length];
  }

  var canvas = null;
  var gl = null;
  var mesh = null;
  var cylMesh = null;
  var program = null;

  var active = false;
  var locked = false;
  var dialogueOpen = false;
  var panelOpen = false;
  var currentRoomId = null;
  var roomData = null;
  var player = { x: 0, z: 0, yaw: 0, pitch: 0 };
  var keys = Object.create(null);
  var activeProp = null;
  var lastTime = 0;

  var promptEl = null;
  var hintEl = null;
  var crosshairEl = null;
  var actionBtn = null;

  var isTouch = (typeof window !== "undefined") &&
    (("ontouchstart" in window) ||
     (typeof navigator !== "undefined" && navigator.maxTouchPoints > 0) ||
     (window.matchMedia && window.matchMedia("(hover: none)").matches));
  var touchStrafe = 0;
  var touchForward = 0;
  var joyZone = null;
  var lookZone = null;
  var joyBase = null;
  var joyKnob = null;

  var projLoc, viewLoc, modelLoc, colorLoc, lightLoc, lightColorLoc, fillDirLoc, fillColorLoc, camPosLoc;
  var ambientLoc, fogColorLoc, fogNearLoc, fogFarLoc, unlitLoc;
  var posLoc, nrmLoc;

  /* ==========================================================================
     Room helper factories
     ======================================================================== */
  function box(cx, cy, cz, sx, sy, sz, color, unlit, ry) {
    return { x: cx, y: cy, z: cz, sx: sx, sy: sy, sz: sz, color: color, unlit: !!unlit, mesh: "cube", rx: 0, ry: ry || 0, rz: 0 };
  }
  function aabb(cx, cz, sx, sz) {
    return { minX: cx - sx / 2, maxX: cx + sx / 2, minZ: cz - sz / 2, maxZ: cz + sz / 2 };
  }
  function storyProp(objectId, x, y, z, sx, sy, sz, color, unlit) {
    return { kind: "story", objectId: objectId, x: x, y: y, z: z, sx: sx, sy: sy, sz: sz, color: color, unlit: !!unlit, mesh: "cube", rx: 0, ry: 0, rz: 0 };
  }
  function navDoor(target, label, x, y, z, sx, sy, sz) {
    return { kind: "nav", target: target, label: label, x: x, y: y, z: z, sx: sx, sy: sy, sz: sz, color: COL.door, unlit: false, mesh: "cube", rx: 0, ry: 0, rz: 0 };
  }

  // Shortcuts for pushing decor and colliders.
  function B(out, x, y, z, sx, sy, sz, color, unlit, ry) {
    out.decor.push(box(x, y, z, sx, sy, sz, color, !!unlit, ry));
  }
  function C(out, x, z, sx, sz) {
    out.colliders.push(aabb(x, z, sx, sz));
  }
  // Cylinder decor helper. axis: "y" (vertical), "x" or "z" (horizontal), plus optional Y yaw.
  function CY(out, cx, cy, cz, r, len, color, unlit, axis, ry) {
    var item = { x: cx, y: cy, z: cz, color: color, unlit: !!unlit, mesh: "cyl", ry: ry || 0 };
    if (axis === "x") { item.sx = len; item.sy = r; item.sz = r; item.rx = 0; item.rz = Math.PI / 2; }
    else if (axis === "z") { item.sx = r; item.sy = r; item.sz = len; item.rx = Math.PI / 2; item.rz = 0; }
    else { item.sx = r; item.sy = len; item.sz = r; item.rx = 0; item.rz = 0; }
    out.decor.push(item);
  }

  function addPlanks(out, cx, cz, hx, hz, color, spacing, dir) {
    color = color || COL.plank;
    spacing = spacing || 0.5;
    var i, v;
    if (dir === "z") {
      for (i = 0; ; i++) {
        v = cx - hx + spacing * (i + 0.5);
        if (v > cx + hx) break;
        B(out, v, 0.008, cz, 0.015, 0.008, hz * 2, color, false);
      }
    } else {
      for (i = 0; ; i++) {
        v = cz - hz + spacing * (i + 0.5);
        if (v > cz + hz) break;
        B(out, cx, 0.008, v, hx * 2, 0.008, 0.015, color, false);
      }
    }
  }

  function addShell(out, cx, cz, hx, hz, wallH, wallT, opts) {
    opts = opts || {};
    var wc = opts.wallColor || COL.wall;
    var fc = opts.floorColor || COL.floor;
    var cc = opts.ceilingColor || COL.ceiling;
    var bb = opts.baseboardColor || COL.baseboard;
    var cr = opts.crownColor || COL.crown;

    var inN = cz - hz;
    var inS = cz + hz;
    var inE = cx + hx;
    var inW = cx - hx;

    // floor and ceiling slabs
    B(out, cx, -0.1, cz, hx * 2, 0.2, hz * 2, fc, false);
    B(out, cx, wallH + 0.1, cz, hx * 2, 0.2, hz * 2, cc, false);

    // four walls + colliders
    B(out, cx, wallH / 2, cz - hz - wallT / 2, hx * 2 + wallT, wallH, wallT, wc, false);
    C(out, cx, cz - hz - wallT / 2, hx * 2 + wallT, wallT);
    B(out, cx, wallH / 2, cz + hz + wallT / 2, hx * 2 + wallT, wallH, wallT, wc, false);
    C(out, cx, cz + hz + wallT / 2, hx * 2 + wallT, wallT);
    B(out, cx + hx + wallT / 2, wallH / 2, cz, wallT, wallH, hz * 2 + wallT, wc, false);
    C(out, cx + hx + wallT / 2, cz, wallT, hz * 2 + wallT);
    B(out, cx - hx - wallT / 2, wallH / 2, cz, wallT, wallH, hz * 2 + wallT, wc, false);
    C(out, cx - hx - wallT / 2, cz, wallT, hz * 2 + wallT);

    // baseboards + crown molding
    var bbh = 0.16, crh = 0.14, inset = 0.035;
    B(out, cx, bbh / 2, inN + inset, hx * 2, bbh, 0.07, bb, false);
    B(out, cx, wallH - crh / 2, inN + inset, hx * 2, crh, 0.08, cr, false);
    B(out, cx, bbh / 2, inS - inset, hx * 2, bbh, 0.07, bb, false);
    B(out, cx, wallH - crh / 2, inS - inset, hx * 2, crh, 0.08, cr, false);
    B(out, inE - inset, bbh / 2, cz, 0.07, bbh, hz * 2, bb, false);
    B(out, inE - inset, wallH - crh / 2, cz, 0.08, crh, hz * 2, cr, false);
    B(out, inW + inset, bbh / 2, cz, 0.07, bbh, hz * 2, bb, false);
    B(out, inW + inset, wallH - crh / 2, cz, 0.08, crh, hz * 2, cr, false);

    // optional paneled wainscot band with vertical stiles
    if (opts.wainscot) {
      var wh = opts.wainscotH || 0.9;
      B(out, cx, wh / 2, inN + inset + 0.01, hx * 2, wh, 0.05, opts.wainscot, false);
      B(out, cx, wh / 2, inS - inset - 0.01, hx * 2, wh, 0.05, opts.wainscot, false);
      B(out, inE - inset - 0.01, wh / 2, cz, 0.05, wh, hz * 2, opts.wainscot, false);
      B(out, inW + inset + 0.01, wh / 2, cz, 0.05, wh, hz * 2, opts.wainscot, false);
      var wc2 = opts.wainscotLine || opts.chairRail || COL.chairRail;
      var wsp = opts.wainscotSpacing || 0.9;
      var sx, si;
      for (sx = cx - hx + wsp; sx < cx + hx; sx += wsp) {
        B(out, sx, wh / 2, inN + inset + 0.04, 0.05, wh - 0.02, 0.05, wc2, false);
        B(out, sx, wh / 2, inS - inset - 0.04, 0.05, wh - 0.02, 0.05, wc2, false);
      }
      for (si = cz - hz + wsp; si < cz + hz; si += wsp) {
        B(out, inE - inset - 0.04, wh / 2, si, 0.05, wh - 0.02, 0.05, wc2, false);
        B(out, inW + inset + 0.04, wh / 2, si, 0.05, wh - 0.02, 0.05, wc2, false);
      }
    }

    // optional picture / chair rail
    if (opts.chairRail) {
      var ry = opts.chairRailY || 1.0;
      B(out, cx, ry, inN + inset + 0.02, hx * 2, 0.04, 0.04, opts.chairRail, false);
      B(out, cx, ry, inS - inset - 0.02, hx * 2, 0.04, 0.04, opts.chairRail, false);
      B(out, inE - inset - 0.02, ry, cz, 0.04, 0.04, hz * 2, opts.chairRail, false);
      B(out, inW + inset + 0.02, ry, cz, 0.04, 0.04, hz * 2, opts.chairRail, false);
    }

    // optional upper-wall picture panels (elegant framed rectangles)
    if (opts.wallPanels) {
      var py = opts.wallPanelY || 1.8;
      var ph = opts.wallPanelH || 1.0;
      var pw = opts.wallPanelW || 1.1;
      var pt = opts.wallPanelColor || COL.chairRail;
      var pstep = opts.wallPanelStep || 1.6;
      var px;
      for (px = cx - hx + 1.0; px < cx + hx - 0.6; px += pstep) {
        B(out, px, py, inN + inset + 0.05, pw, ph, 0.03, pt, false);
        B(out, px, py, inS - inset - 0.05, pw, ph, 0.03, pt, false);
      }
      for (px = cz - hz + 1.0; px < cz + hz - 0.6; px += pstep) {
        B(out, inE - inset - 0.05, py, px, 0.03, ph, pw, pt, false);
        B(out, inW + inset + 0.05, py, px, 0.03, ph, pw, pt, false);
      }
    }

    if (opts.planks) {
      addPlanks(out, cx, cz, hx, hz, opts.planks.color, opts.planks.spacing || 0.5, opts.planks.dir || "z");
    }
  }

  /* ==========================================================================
     Furniture builders (axis-aligned, lightweight)
     ======================================================================== */

  function addRug(out, cx, cz, w, len, base, border, opts) {
    base = base || COL.rugWine;
    border = border || COL.rugGold;
    opts = opts || {};
    var ry = opts.ry || 0;
    B(out, cx, 0.006, cz, w, 0.014, len, border, false, ry);
    B(out, cx, 0.013, cz, w - 0.22, 0.012, len - 0.22, base, false, ry);
    B(out, cx, 0.017, cz, w - 0.62, 0.008, len - 0.62, opts.inner || COL.rugIvory, false, ry);
  }

  function addBed(out, cx, cz, w, len, opts) {
    opts = opts || {};
    var headZ = cz - len / 2;
    var footZ = cz + len / 2;
    var woodH = opts.wood || COL.woodMid;
    var headC = opts.headColor || COL.woodRose;

    // Upholstered headboard with a rounded cap and turned posts
    B(out, cx, 0.98, headZ + 0.08, w + 0.3, 1.05, 0.16, headC, false);
    B(out, cx, 1.16, headZ + 0.08, w + 0.18, 0.62, 0.18, opts.headPanel || COL.woodMid, false);
    CY(out, cx, 1.56, headZ + 0.08, 0.055, w + 0.3, woodH, false, "x");
    CY(out, cx - w / 2 - 0.1, 0.62, headZ + 0.08, 0.055, 1.24, woodH, false, "y");
    CY(out, cx + w / 2 + 0.1, 0.62, headZ + 0.08, 0.055, 1.24, woodH, false, "y");

    // Footboard with rounded cap
    B(out, cx, 0.52, footZ - 0.06, w + 0.2, 0.5, 0.1, woodH, false);
    CY(out, cx, 0.8, footZ - 0.06, 0.045, w + 0.2, woodH, false, "x");
    CY(out, cx - w / 2 - 0.04, 0.4, footZ - 0.06, 0.045, 0.5, woodH, false, "y");
    CY(out, cx + w / 2 + 0.04, 0.4, footZ - 0.06, 0.045, 0.5, woodH, false, "y");

    // Side rails
    B(out, cx - w / 2 - 0.02, 0.24, cz, 0.09, 0.18, len - 0.5, woodH, false);
    B(out, cx + w / 2 + 0.02, 0.24, cz, 0.09, 0.18, len - 0.5, woodH, false);

    // Turned legs
    var lx = w / 2 - 0.02, lz1 = headZ + 0.32, lz2 = footZ - 0.32;
    CY(out, cx - lx, 0.13, lz1, 0.04, 0.26, woodH, false, "y");
    CY(out, cx + lx, 0.13, lz1, 0.04, 0.26, woodH, false, "y");
    CY(out, cx - lx, 0.13, lz2, 0.04, 0.26, woodH, false, "y");
    CY(out, cx + lx, 0.13, lz2, 0.04, 0.26, woodH, false, "y");

    // Mattress, duvet, fold and layered pillows
    B(out, cx, 0.42, cz, w, 0.2, len - 0.3, COL.linen, false);
    B(out, cx, 0.56, cz + len * 0.1, w + 0.04, 0.1, len * 0.56, opts.duvet || COL.duvet, false);
    B(out, cx, 0.53, headZ + 0.42, w + 0.06, 0.1, 0.5, opts.duvet || COL.duvet, false);
    B(out, cx - w * 0.24, 0.6, headZ + 0.32, w * 0.4, 0.15, 0.17, opts.pillow || COL.pillow, false);
    B(out, cx + w * 0.24, 0.6, headZ + 0.32, w * 0.4, 0.15, 0.17, opts.pillow || COL.pillow, false);
    B(out, cx - w * 0.13, 0.62, headZ + 0.34, w * 0.3, 0.12, 0.15, COL.linenCool, false);

    // Throw across the foot of the bed
    B(out, cx, 0.5, footZ - 0.4, w * 0.66, 0.06, len * 0.26, opts.throw || COL.velvetBurgundy, false);
    C(out, cx, cz, w + 0.5, len + 0.5);
  }

  function addNightstand(out, cx, cz, w, d, h, opts) {
    opts = opts || {};
    h = h || 0.58;
    var body = opts.body || COL.woodMid;
    var topC = opts.top || COL.woodWarm;
    B(out, cx, h / 2, cz, w, h, d, body, false);
    B(out, cx, h + 0.02, cz, w + 0.07, 0.035, d + 0.07, topC, false);
    B(out, cx, h * 0.4, cz + d / 2 + 0.012, w * 0.74, h * 0.3, 0.03, opts.panel || COL.woodDark, false);
    B(out, cx, h * 0.4, cz + d / 2 + 0.034, w * 0.56, h * 0.14, 0.03, opts.panel || COL.woodDark, false);
    B(out, cx, h * 0.4, cz + d / 2 + 0.036, 0.05, 0.05, 0.03, COL.brassBright, false);
    var lx = w / 2 - 0.04, lz = d / 2 - 0.04;
    CY(out, cx - lx, 0.09, cz - lz, 0.03, 0.18, opts.leg || COL.woodDark, false, "y");
    CY(out, cx + lx, 0.09, cz - lz, 0.03, 0.18, opts.leg || COL.woodDark, false, "y");
    CY(out, cx - lx, 0.09, cz + lz, 0.03, 0.18, opts.leg || COL.woodDark, false, "y");
    CY(out, cx + lx, 0.09, cz + lz, 0.03, 0.18, opts.leg || COL.woodDark, false, "y");
    C(out, cx, cz, w + 0.1, d + 0.1);
  }

  function addLamp(out, cx, cz, baseY, h, opts) {
    opts = opts || {};
    h = h || 1.5;
    var base = opts.base || COL.lampBrass;
    var shade = opts.shade || COL.shadeWarm;
    CY(out, cx, baseY + 0.045, cz, 0.13, 0.09, base, false, "y");
    CY(out, cx, baseY + 0.1, cz, 0.08, 0.06, base, false, "y");
    CY(out, cx, baseY + h / 2 + 0.05, cz, 0.028, h - 0.18, base, false, "y");
    B(out, cx, baseY + h - 0.1, cz, 0.3, 0.17, 0.3, shade, false);
    B(out, cx, baseY + h - 0.06, cz, 0.24, 0.08, 0.24, COL.wool, false);
    CY(out, cx, baseY + h - 0.07, cz, 0.07, 0.07, COL.bulbWarm, true, "y");
    B(out, cx, 0.016, cz, 1.15, 0.03, 1.15, opts.pool || COL.poolWarm, true);
  }

  function addCabinet(out, cx, cz, w, d, h, face, opts) {
    opts = opts || {};
    var body = opts.body || COL.woodDark;
    var top = opts.top || COL.woodMid;
    var accent = opts.accent || COL.brass;
    var plinth = opts.plinth || COL.woodRose;

    // Plinth, body, two-tier crown
    B(out, cx, 0.045, cz, w + 0.1, 0.09, d + 0.1, plinth, false);
    B(out, cx, h / 2 + 0.02, cz, w, h - 0.04, d, body, false);
    if (opts.crown !== false) {
      B(out, cx, h + 0.03, cz, w + 0.08, 0.06, d + 0.08, opts.crownColor || COL.crown, false);
      B(out, cx, h + 0.1, cz, w + 0.02, 0.05, d + 0.02, opts.crownColor || COL.crown, false);
    }
    // Bun feet
    var flx = w / 2 - 0.06, flz = d / 2 - 0.06;
    CY(out, cx - flx, 0.04, cz - flz, 0.05, 0.08, plinth, false, "y");
    CY(out, cx + flx, 0.04, cz - flz, 0.05, 0.08, plinth, false, "y");
    CY(out, cx - flx, 0.04, cz + flz, 0.05, 0.08, plinth, false, "y");
    CY(out, cx + flx, 0.04, cz + flz, 0.05, 0.08, plinth, false, "y");

    var frontOff, span;
    if (face === "n") { frontOff = -d / 2 - 0.012; span = w; }
    else if (face === "s") { frontOff = d / 2 + 0.012; span = w; }
    else if (face === "e") { frontOff = w / 2 + 0.012; span = d; }
    else { frontOff = -w / 2 - 0.012; span = d; }

    var horizontal = (face === "n" || face === "s");

    if (opts.kind === "bookshelf") {
      var rows = opts.rows || 4;
      var gap = h / (rows + 1);
      var r, b, count, bw, bx, bz, yy, bh;
      // Recessed back panel
      if (horizontal) {
        B(out, cx, h / 2, cz + (face === "n" ? -d / 2 + 0.03 : d / 2 - 0.03), w - 0.06, h - 0.06, 0.02, opts.back || COL.ash, false);
      } else {
        B(out, cx + (face === "e" ? w / 2 - 0.03 : -w / 2 + 0.03), h / 2, cz, 0.02, h - 0.06, d - 0.06, opts.back || COL.ash, false);
      }
      for (r = 1; r <= rows; r++) {
        if (horizontal) {
          B(out, cx, r * gap, cz + (face === "n" ? -0.02 : 0.02), w - 0.06, 0.045, d - 0.12, top, false);
        } else {
          B(out, cx + (face === "e" ? 0.02 : -0.02), r * gap, cz, d - 0.12, 0.045, w - 0.06, top, false);
        }
      }
      for (r = 0; r < rows; r++) {
        yy = gap * (r + 0.5);
        count = 6 + (r % 5);
        for (b = 0; b < count; b++) {
          bw = (span - 0.24) / count;
          bh = gap - 0.14 - (b % 3) * 0.06;
          if (horizontal) {
            bx = cx - span / 2 + 0.12 + bw * (b + 0.5);
            B(out, bx, yy + (gap - 0.14 - bh) / 2 - 0.02, cz + frontOff + 0.03, bw - 0.025, bh, d * 0.52, bookColor(r + b), false);
          } else {
            bz = cz - span / 2 + 0.12 + bw * (b + 0.5);
            B(out, cx + frontOff + 0.03, yy + (gap - 0.14 - bh) / 2 - 0.02, bz, d * 0.52, bh, bw - 0.025, bookColor(r + b), false);
          }
        }
        // One leaning book for life
        if (horizontal) {
          B(out, cx - span / 2 + 0.1, yy + 0.03, cz + frontOff + 0.02, 0.05, gap - 0.2, d * 0.5, COL.bookCream, false, -0.35);
        } else {
          B(out, cx + frontOff + 0.02, yy + 0.03, cz - span / 2 + 0.1, d * 0.5, gap - 0.2, 0.05, COL.bookCream, false, 0.35);
        }
      }
      // Decorative vase and candle on the top shelf
      if (horizontal) {
        CY(out, cx + span * 0.28, gap * (rows + 0.5), cz + frontOff + 0.02, 0.06, 0.22, COL.ceramicBlue, false, "y");
        CY(out, cx - span * 0.28, gap * (rows + 0.5), cz + frontOff + 0.02, 0.03, 0.14, COL.ceramic, false, "y");
      } else {
        CY(out, cx + frontOff + 0.02, gap * (rows + 0.5), cz + span * 0.28, 0.06, 0.22, COL.ceramicBlue, false, "y");
        CY(out, cx + frontOff + 0.02, gap * (rows + 0.5), cz - span * 0.28, 0.03, 0.14, COL.ceramic, false, "y");
      }
    } else {
      var half = span / 2;
      var pw = half - 0.05, ph = h * 0.82;
      if (horizontal) {
        B(out, cx - half / 2, h * 0.5, cz + frontOff, pw, ph, 0.025, top, false);
        B(out, cx + half / 2, h * 0.5, cz + frontOff, pw, ph, 0.025, top, false);
        B(out, cx - half / 2, h * 0.5, cz + frontOff + 0.02, pw - 0.14, ph - 0.16, 0.02, body, false);
        B(out, cx + half / 2, h * 0.5, cz + frontOff + 0.02, pw - 0.14, ph - 0.16, 0.02, body, false);
        B(out, cx - half / 2 + 0.06, h * 0.5, cz + frontOff + 0.035, 0.035, 0.16, 0.03, accent, false);
        B(out, cx + half / 2 + 0.06, h * 0.5, cz + frontOff + 0.035, 0.035, 0.16, 0.03, accent, false);
      } else {
        B(out, cx + frontOff, h * 0.5, cz - half / 2, 0.025, ph, pw, top, false);
        B(out, cx + frontOff, h * 0.5, cz + half / 2, 0.025, ph, pw, top, false);
        B(out, cx + frontOff + 0.02, h * 0.5, cz - half / 2, 0.02, ph - 0.16, pw - 0.14, body, false);
        B(out, cx + frontOff + 0.02, h * 0.5, cz + half / 2, 0.02, ph - 0.16, pw - 0.14, body, false);
        B(out, cx + frontOff + 0.035, h * 0.5, cz - half / 2 + 0.06, 0.03, 0.16, 0.035, accent, false);
        B(out, cx + frontOff + 0.035, h * 0.5, cz + half / 2 + 0.06, 0.03, 0.16, 0.035, accent, false);
      }
    }
    C(out, cx, cz, w + 0.12, d + 0.12);
  }

  function addTable(out, cx, cz, w, len, h, opts) {
    opts = opts || {};
    h = h || 0.44;
    var top = opts.top || COL.woodMid;
    var leg = opts.leg || COL.woodDark;
    B(out, cx, h, cz, w, 0.06, len, top, false);
    B(out, cx, h - 0.02, cz, w - 0.05, 0.03, len - 0.05, opts.apron || COL.woodWarm, false);
    var lx = w / 2 - 0.08, lz = len / 2 - 0.08;
    CY(out, cx - lx, h / 2, cz - lz, 0.035, h, leg, false, "y");
    CY(out, cx + lx, h / 2, cz - lz, 0.035, h, leg, false, "y");
    CY(out, cx - lx, h / 2, cz + lz, 0.035, h, leg, false, "y");
    CY(out, cx + lx, h / 2, cz + lz, 0.035, h, leg, false, "y");
    C(out, cx, cz, w + 0.1, len + 0.1);
  }

  function addChair(out, cx, cz, opts) {
    opts = opts || {};
    var wood = opts.wood || COL.woodDark;
    var seat = opts.seat || COL.velvet;
    var ry = opts.ry || 0;
    B(out, cx, 0.46, cz, 0.48, 0.08, 0.48, seat, false, ry);
    B(out, cx, 0.9, cz - 0.21, 0.5, 0.85, 0.08, wood, false, ry);
    CY(out, cx, 1.36, cz - 0.21, 0.045, 0.5, wood, false, "x", ry);
    CY(out, cx - 0.19, 0.23, cz - 0.19, 0.028, 0.46, wood, false, "y");
    CY(out, cx + 0.19, 0.23, cz - 0.19, 0.028, 0.46, wood, false, "y");
    CY(out, cx - 0.19, 0.23, cz + 0.19, 0.028, 0.46, wood, false, "y");
    CY(out, cx + 0.19, 0.23, cz + 0.19, 0.028, 0.46, wood, false, "y");
    C(out, cx, cz, 0.62, 0.62);
  }

  function addSofa(out, cx, cz, w, len, opts) {
    opts = opts || {};
    var col = opts.color || COL.velvet;
    var ry = opts.ry || 0;
    var wood = opts.wood || COL.woodDark;
    B(out, cx, 0.3, cz, w, 0.32, len, col, false, ry);
    B(out, cx, 0.66, cz - len / 2 + 0.1, w, 0.74, 0.24, col, false, ry);
    CY(out, cx - w / 2 + 0.1, 0.5, cz, 0.09, len - 0.1, col, false, "z", ry);
    CY(out, cx + w / 2 - 0.1, 0.5, cz, 0.09, len - 0.1, col, false, "z", ry);
    B(out, cx - w / 4, 0.52, cz, w * 0.4, 0.13, len - 0.28, opts.cushion || COL.velvetBurgundy, false, ry);
    B(out, cx + w / 4, 0.52, cz, w * 0.4, 0.13, len - 0.28, opts.cushion || COL.velvetBurgundy, false, ry);
    B(out, cx - w / 4, 0.74, cz - len / 2 + 0.16, w * 0.38, 0.26, 0.22, opts.throwPillow || COL.linenCool, false, ry);
    B(out, cx + w / 4, 0.74, cz - len / 2 + 0.16, w * 0.38, 0.26, 0.22, opts.throwPillow || COL.linenCool, false, ry);
    var lx = w / 2 - 0.1, lz = len / 2 - 0.12;
    CY(out, cx - lx, 0.07, cz - lz, 0.035, 0.14, wood, false, "y");
    CY(out, cx + lx, 0.07, cz - lz, 0.035, 0.14, wood, false, "y");
    CY(out, cx - lx, 0.07, cz + lz, 0.035, 0.14, wood, false, "y");
    CY(out, cx + lx, 0.07, cz + lz, 0.035, 0.14, wood, false, "y");
    C(out, cx, cz, w + 0.14, len + 0.14);
  }

  function addCounter(out, cx, cz, w, len, h, opts) {
    opts = opts || {};
    h = h || 0.92;
    var body = opts.body || COL.woodMid;
    var topC = opts.top || COL.ceramic;
    B(out, cx, 0.06, cz, w + 0.08, 0.12, len + 0.08, opts.plinth || COL.woodDark, false);
    B(out, cx, h / 2 + 0.02, cz, w, h - 0.04, len, body, false);
    B(out, cx, h + 0.02, cz, w + 0.06, 0.05, len + 0.06, topC, false);
    var doorW = w / 3;
    var dz = len / 2 + 0.02;
    var j;
    for (j = -1; j <= 1; j++) {
      B(out, cx + j * doorW, h * 0.42, cz + dz, doorW - 0.06, h * 0.5, 0.03, opts.panel || COL.woodDark, false);
      B(out, cx + j * doorW, h * 0.42, cz + dz + 0.03, doorW - 0.2, h * 0.26, 0.03, body, false);
      B(out, cx + j * doorW + 0.07, h * 0.42, cz + dz + 0.035, 0.03, 0.1, 0.03, COL.brass, false);
    }
    C(out, cx, cz, w + 0.1, len + 0.1);
  }

  function addFireplace(out, cx, cz, w, h, opts) {
    opts = opts || {};
    var surround = opts.surround || COL.marble;
    var fire = opts.fire || COL.warm;
    B(out, cx, 0.1, cz + 0.14, w + 0.5, 0.2, 0.72, opts.hearth || COL.marbleVein, false);
    B(out, cx - w / 2 - 0.12, h / 2, cz, 0.18, h, 0.3, surround, false);
    B(out, cx + w / 2 + 0.12, h / 2, cz, 0.18, h, 0.3, surround, false);
    B(out, cx, h + 0.06, cz, w + 0.62, 0.14, 0.42, surround, false);
    B(out, cx, h + 0.17, cz, w + 0.42, 0.06, 0.34, surround, false);
    B(out, cx, h * 0.42, cz + 0.03, w, h * 0.78, 0.22, COL.dark, false);
    B(out, cx, 0.2, cz + 0.06, w - 0.24, 0.4, 0.18, COL.ash, false);
    B(out, cx, 0.18, cz + 0.06, w - 0.44, 0.28, 0.12, fire, true);
    B(out, cx, 0.014, cz + 0.62, w + 0.8, 0.028, 1.1, COL.poolWarm, true);
    CY(out, cx - w / 2 - 0.24, 0.22, cz + 0.1, 0.02, 0.42, COL.iron, false, "y");
    CY(out, cx + w / 2 + 0.24, 0.22, cz + 0.1, 0.02, 0.42, COL.iron, false, "y");
    C(out, cx, cz, w + 0.7, 0.7);
  }

  function addFridge(out, cx, cz, w, d, h, opts) {
    opts = opts || {};
    var body = opts.body || COL.woodDark;
    B(out, cx, h / 2, cz, w, h, d, body, false);
    B(out, cx, h * 0.78, cz + d / 2 + 0.01, w - 0.06, h * 0.36, 0.02, COL.ceramic, false);
    B(out, cx, h * 0.34, cz + d / 2 + 0.01, w - 0.06, h * 0.55, 0.02, COL.ceramic, false);
    B(out, cx - w / 2 + 0.06, h * 0.78, cz + d / 2 + 0.03, 0.04, 0.5, 0.03, COL.brass, false);
    B(out, cx + w / 2 - 0.06, h * 0.34, cz + d / 2 + 0.03, 0.04, 0.5, 0.03, COL.brass, false);
    C(out, cx, cz, w + 0.1, d + 0.1);
  }

  // Framed art with an inner art panel; axis "z" hangs on N/S walls, "x" on E/W.
  function addPicture(out, x, y, z, w, h, axis, opts) {
    opts = opts || {};
    var frame = opts.frame || COL.frameGold;
    var art = opts.art || COL.redDim;
    B(out, x, y, z, w + 0.14, h + 0.14, 0.06, frame, false);
    B(out, x, y, z, w, h, 0.03, art, false);
  }

  // A thin framed photograph (uses story prop color pass-through for its subject).
  function addPhotoFrame(out, x, y, z, w, h, axis, opts) {
    opts = opts || {};
    var frame = opts.frame || COL.frameBlack;
    B(out, x, y, z, w + 0.1, h + 0.1, 0.05, frame, false);
    B(out, x, y, z, w, h, 0.03, opts.subject || COL.paperOld, false);
  }

  function addCurtains(out, x, y, z, w, h, axis, opts) {
    opts = opts || {};
    var col = opts.color || COL.curtain;
    var valance = opts.valance || COL.curtainDeep;
    var rod = opts.rod || COL.woodDark;
    var cw = opts.w || 0.26;
    var rodY = y + h / 2 + 0.14;
    if (axis === "z") {
      CY(out, x, rodY, z + 0.08, 0.022, w + cw * 2 + 0.16, rod, false, "x");
      B(out, x - w / 2 - cw / 2, y - 0.06, z + 0.08, cw, h + 0.34, 0.08, col, false);
      B(out, x + w / 2 + cw / 2, y - 0.06, z + 0.08, cw, h + 0.34, 0.08, col, false);
      B(out, x - w / 2 - cw / 2 - 0.04, y - 0.12, z + 0.07, 0.05, h + 0.4, 0.09, col, false);
      B(out, x + w / 2 + cw / 2 + 0.04, y - 0.12, z + 0.07, 0.05, h + 0.4, 0.09, col, false);
      B(out, x, rodY + 0.11, z + 0.08, w + cw * 2 + 0.16, 0.22, 0.1, valance, false);
    } else {
      CY(out, x + 0.08, rodY, z, 0.022, w + cw * 2 + 0.16, rod, false, "z");
      B(out, x + 0.08, y - 0.06, z - w / 2 - cw / 2, 0.08, h + 0.34, cw, col, false);
      B(out, x + 0.08, y - 0.06, z + w / 2 + cw / 2, 0.08, h + 0.34, cw, col, false);
      B(out, x + 0.07, y - 0.12, z - w / 2 - cw / 2 - 0.04, 0.09, h + 0.4, 0.05, col, false);
      B(out, x + 0.07, y - 0.12, z + w / 2 + cw / 2 + 0.04, 0.09, h + 0.4, 0.05, col, false);
      B(out, x + 0.08, rodY + 0.11, z, 0.1, 0.22, w + cw * 2 + 0.16, valance, false);
    }
  }

  // Warm brass wall sconce with a candle glow.
  function addWallSconce(out, x, y, z, axis, opts) {
    opts = opts || {};
    var brass = opts.brass || COL.brass;
    if (axis === "z") {
      B(out, x, y, z + 0.05, 0.16, 0.26, 0.06, brass, false);
      B(out, x, y + 0.16, z + 0.1, 0.1, 0.12, 0.08, COL.ceramic, false);
      CY(out, x, y + 0.24, z + 0.1, 0.02, 0.05, COL.bulbWarm, true, "y");
    } else {
      B(out, x + 0.05, y, z, 0.06, 0.26, 0.16, brass, false);
      B(out, x + 0.1, y + 0.16, z, 0.08, 0.12, 0.1, COL.ceramic, false);
      CY(out, x + 0.1, y + 0.24, z, 0.02, 0.05, COL.bulbWarm, true, "y");
    }
  }

  // Heavy ceiling beam for study / final room character.
  function addCeilingBeam(out, cx, cz, w, depth, opts) {
    opts = opts || {};
    var col = opts.color || COL.woodDark;
    B(out, cx, 2.82, cz, w, 0.2, depth, col, false);
  }

  /* ==========================================================================
     Windows, doors, pictures
     ======================================================================== */

  function addWindow(out, x, y, z, w, h, axis, opts) {
    opts = opts || {};
    var glassCol = opts.glass || COL.glass;
    var frameCol = opts.frame || COL.frame;
    var sillCol = opts.sill || COL.wood;
    var ft = 0.05;

    if (axis === "z") {
      // glass with cross mullions
      B(out, x, y, z, w, h, 0.05, glassCol, true);
      B(out, x, y, z, 0.045, h, 0.07, frameCol, false);
      B(out, x, y, z, w, 0.045, 0.07, frameCol, false);
      // frame
      B(out, x, y + h / 2 + ft / 2, z, w + ft * 2, ft, 0.12, frameCol, false);
      B(out, x, y - h / 2 - ft / 2, z, w + ft * 2, ft, 0.12, frameCol, false);
      B(out, x - w / 2 - ft / 2, y, z, ft, h, 0.12, frameCol, false);
      B(out, x + w / 2 + ft / 2, y, z, ft, h, 0.12, frameCol, false);
      // deep sill + apron
      B(out, x, y - h / 2 - ft - 0.02, z, w + ft * 2 + 0.18, 0.05, 0.2, sillCol, false);
      B(out, x, y - h / 2 - ft - 0.08, z, w + ft * 2 + 0.04, 0.07, 0.16, sillCol, false);
      addCurtains(out, x, y, z, w, h, "z", opts);
    } else {
      B(out, x, y, z, 0.05, h, w, glassCol, true);
      B(out, x, y, z, 0.07, h, 0.045, frameCol, false);
      B(out, x, y, z, 0.07, 0.045, w, frameCol, false);
      B(out, x, y + h / 2 + ft / 2, z, 0.12, ft, w + ft * 2, frameCol, false);
      B(out, x, y - h / 2 - ft / 2, z, 0.12, ft, w + ft * 2, frameCol, false);
      B(out, x, y, z - w / 2 - ft / 2, 0.12, h, ft, frameCol, false);
      B(out, x, y, z + w / 2 + ft / 2, 0.12, h, ft, frameCol, false);
      B(out, x, y - h / 2 - ft - 0.02, z, 0.2, 0.05, w + ft * 2 + 0.18, sillCol, false);
      B(out, x, y - h / 2 - ft - 0.08, z, 0.16, 0.07, w + ft * 2 + 0.04, sillCol, false);
      addCurtains(out, x, y, z, w, h, "x", opts);
    }
  }

  function doorFrame(out, x, y, z, w, h, axis, color) {
    color = color || COL.frame;
    var t = 0.07, d = 0.14;
    if (axis === "z") {
      B(out, x - w / 2 - t / 2, y, z, t, h + t, d, color, false);
      B(out, x + w / 2 + t / 2, y, z, t, h + t, d, color, false);
      B(out, x, y + h / 2 + t / 2, z, w + t * 2, t, d, color, false);
    } else {
      B(out, x, y, z - w / 2 - t / 2, d, h + t, t, color, false);
      B(out, x, y, z + w / 2 + t / 2, d, h + t, t, color, false);
      B(out, x, y + h / 2 + t / 2, z, d, t, w + t * 2, color, false);
    }
  }

  function doorPanels(out, prop, axis, color) {
    color = color || COL.doorPanel;
    var w = axis === "z" ? prop.sx : prop.sz;
    var h = prop.sy;
    var t = axis === "z" ? prop.sz : prop.sx;
    var pw = w * 0.52, ph = h * 0.24;
    var py1 = prop.y - h * 0.16, py2 = prop.y + h * 0.16;
    var sides = [1, -1];
    for (var i = 0; i < sides.length; i++) {
      var off = sides[i] * (t / 2 + 0.014);
      if (axis === "z") {
        B(out, prop.x, py1, prop.z + off, pw, ph, 0.02, color, false);
        B(out, prop.x, py2, prop.z + off, pw, ph, 0.02, color, false);
      } else {
        B(out, prop.x + off, py1, prop.z, 0.02, ph, pw, color, false);
        B(out, prop.x + off, py2, prop.z, 0.02, ph, pw, color, false);
      }
    }
    var hy = prop.y + h * 0.02;
    if (axis === "z") {
      B(out, prop.x + w / 2 - 0.07, hy, prop.z + (t / 2 + 0.035), 0.035, 0.13, 0.02, COL.brass, false);
    } else {
      B(out, prop.x + (t / 2 + 0.035), hy, prop.z + w / 2 - 0.07, 0.02, 0.13, 0.035, COL.brass, false);
    }
  }

  function addDoorProp(out, prop, axis, panelColor) {
    var w = axis === "z" ? prop.sx : prop.sz;
    doorFrame(out, prop.x, prop.y, prop.z, w, prop.sy, axis);
    out.props.push(prop);
    doorPanels(out, prop, axis, panelColor);
  }

  function frameProp(out, prop, axis, color) {
    color = color || COL.frame;
    var w = axis === "x" ? prop.sz : prop.sx;
    var h = prop.sy;
    var t = 0.05;
    if (axis === "x") {
      B(out, prop.x, prop.y + h / 2 + t / 2, prop.z, 0.08, t, w + t * 2, color, false);
      B(out, prop.x, prop.y - h / 2 - t / 2, prop.z, 0.08, t, w + t * 2, color, false);
      B(out, prop.x, prop.y, prop.z - w / 2 - t / 2, 0.08, h, t, color, false);
      B(out, prop.x, prop.y, prop.z + w / 2 + t / 2, 0.08, h, t, color, false);
    } else {
      B(out, prop.x, prop.y + h / 2 + t / 2, prop.z, w + t * 2, t, 0.08, color, false);
      B(out, prop.x, prop.y - h / 2 - t / 2, prop.z, w + t * 2, t, 0.08, color, false);
      B(out, prop.x - w / 2 - t / 2, prop.y, prop.z, t, h, 0.08, color, false);
      B(out, prop.x + w / 2 + t / 2, prop.y, prop.z, t, h, 0.08, color, false);
    }
  }

  /* ==========================================================================
     Room layouts
     ======================================================================== */
  function buildBedroom() {
    var out = { spawn: { x: 0, z: 2.7, yaw: 0 }, ambient: [0.42, 0.37, 0.32], fogNear: 9, fogFar: 27, colliders: [], decor: [], props: [] };
    addShell(out, 0, 0, 4.4, 3.4, 3.0, 0.3, {
      wallColor: COL.plasterWarm, floorColor: COL.woodFloor,
      wainscot: COL.wainscot, chairRail: COL.chairRail, wainscotH: 1.0,
      wallPanels: COL.chairRail, wallPanelY: 1.85, wallPanelH: 0.85, wallPanelW: 1.0, wallPanelStep: 1.7,
      planks: { color: COL.plankLight, spacing: 0.46, dir: "z" }
    });

    // north window with heavy curtains and a cold moonlight pool across the floor
    addWindow(out, -2.6, 1.95, -3.42, 1.9, 1.6, "z", { curtainW: 0.3, curtain: COL.curtainDeep, valance: COL.curtain, sill: COL.woodMid });
    B(out, -2.6, 0.02, -1.7, 2.2, 0.02, 2.9, COL.poolMoon, true);

    // hero bed, head toward north under the window, layered fabric
    addBed(out, -3.0, -0.2, 1.95, 2.7, { wood: COL.woodMid, headColor: COL.woodRose, duvet: COL.duvet, throw: COL.velvetBurgundy, pillow: COL.pillow });

    // nightstands both sides; the west one holds the note and clock
    addNightstand(out, -2.25, -2.55, 0.72, 0.5, 0.8);
    addNightstand(out, -3.85, -1.0, 0.6, 0.45, 0.55);

    // chest with a throw at the foot of the bed
    addCabinet(out, -3.0, 1.7, 1.2, 0.55, 0.6, "n", { body: COL.woodDark, top: COL.woodMid, crown: false });
    B(out, -3.0, 0.66, 1.7, 1.0, 0.05, 0.45, COL.velvetBurgundy, false);

    addRug(out, 0.4, 0.3, 2.9, 2.2, COL.rugWine, COL.rugGold, { inner: COL.rugIvory, ry: 0.06 });

    // wardrobe against the south wall
    addCabinet(out, -1.7, 3.05, 1.2, 0.8, 2.3, "n", { body: COL.woodDark, top: COL.woodMid, accent: COL.brassBright });

    // dresser with a mirror against the south-east wall (depth behind the spawn)
    addCabinet(out, 2.5, 3.05, 1.5, 0.55, 0.85, "n", { body: COL.woodMid, top: COL.woodWarm, accent: COL.brassBright });
    B(out, 2.5, 1.7, 3.32, 0.95, 1.1, 0.06, COL.frameGold, false);
    B(out, 2.5, 1.7, 3.35, 0.8, 0.95, 0.03, COL.moon, true);

    // door to hallway (north, center)
    addDoorProp(out, storyProp("door_hall", 0, 1.15, -3.42, 1.3, 2.3, 0.16, COL.door, false), "z");

    // story props: note and clock on the nightstand
    out.props.push(storyProp("note", -2.25, 0.86, -2.55, 0.34, 0.05, 0.24, COL.paper, false));
    out.props.push(storyProp("clock", -2.45, 0.98, -2.35, 0.2, 0.28, 0.16, COL.warm, true));

    // framed photograph on the east wall
    var photo = storyProp("photograph", 4.36, 1.7, -0.4, 0.1, 0.55, 0.45, COL.paper, false);
    out.props.push(photo);
    frameProp(out, photo, "x", COL.frameGold);

    // upholstered bench under the window
    B(out, -1.1, 0.2, -2.6, 0.95, 0.32, 0.42, COL.woodMid, false);
    B(out, -1.1, 0.4, -2.6, 0.95, 0.08, 0.42, COL.velvet, false);
    CY(out, -1.52, 0.18, -2.6, 0.035, 0.32, COL.woodDark, false, "y");
    CY(out, -0.68, 0.18, -2.6, 0.035, 0.32, COL.woodDark, false, "y");

    // warm floor lamp in the south-east corner
    addLamp(out, 3.4, 2.6, 0, 1.6, { base: COL.lampBrass, shade: COL.shadeWarm });

    return out;
  }

  function buildHallway() {
    var out = { spawn: { x: 0, z: 5.2, yaw: 0 }, ambient: [0.26, 0.27, 0.33], fogNear: 7, fogFar: 30, colliders: [], decor: [], props: [] };
    addShell(out, 0, 0, 1.6, 6.2, 3.0, 0.3, {
      wallColor: COL.wallpaperSage, floorColor: COL.floorWarm,
      wainscot: COL.wainscot, chairRail: COL.chairRail, wainscotH: 1.05,
      planks: { color: COL.plankLight, spacing: 0.45, dir: "z" }
    });

    addRug(out, 0, -0.5, 1.35, 9.4, COL.rugWine, COL.rugGold, { inner: COL.rugIvory });

    addDoorProp(out, storyProp("front_door", 0, 1.15, -6.16, 1.3, 2.3, 0.16, COL.doorDark, false), "z", COL.doorDark);
    addDoorProp(out, storyProp("door_living", 1.56, 1.15, -2.4, 0.16, 2.2, 1.2, COL.door, false), "x");
    addDoorProp(out, storyProp("door_spare", -1.56, 1.15, 1.6, 0.16, 2.2, 1.2, COL.doorDark, false), "x", COL.doorDark);
    addDoorProp(out, storyProp("door_basement", -1.56, 1.1, -1.2, 0.16, 2.0, 1.1, COL.iron, false), "x", COL.iron);

    // stairs going up with newel posts and a balustrade
    out.props.push(storyProp("stairs", 1.2, 1.3, -4.0, 0.9, 1.6, 1.0, COL.wallDim, false));
    B(out, 1.2, 0.35, -4.45, 0.95, 0.2, 0.5, COL.woodMid, false);
    B(out, 1.2, 0.75, -4.2, 0.95, 0.2, 0.5, COL.woodMid, false);
    B(out, 1.2, 1.15, -3.95, 0.95, 0.2, 0.5, COL.woodMid, false);
    CY(out, 1.2 + 0.4, 0.6, -4.45, 0.045, 1.2, COL.woodDark, false, "y");
    CY(out, 1.2 + 0.4, 1.0, -4.2, 0.045, 1.2, COL.woodDark, false, "y");
    CY(out, 1.2 + 0.4, 1.4, -3.95, 0.045, 1.2, COL.woodDark, false, "y");
    CY(out, 1.2 + 0.4, 1.5, -4.2, 0.028, 0.9, COL.woodMid, false, "z");

    // console table with turned legs and the telephone
    addTable(out, -0.85, 0.2, 0.6, 0.4, 0.8, { top: COL.woodMid, leg: COL.woodDark });
    out.props.push(storyProp("telephone", -0.85, 0.98, 0.2, 0.26, 0.3, 0.2, COL.dark, false));

    // mirror on east wall with a brass wall sconce beside it
    var mirror = storyProp("mirror", 1.56, 1.65, 0.6, 0.08, 0.8, 0.5, COL.moon, true);
    out.props.push(mirror);
    frameProp(out, mirror, "x", COL.frameGold);
    addWallSconce(out, 1.56, 1.2, 1.25, "x");

    // hall table against the west wall with a vase
    addTable(out, -1.25, 3.4, 0.36, 0.4, 0.72, { top: COL.woodMid, leg: COL.woodDark });
    CY(out, -1.25, 0.78, 3.4, 0.06, 0.22, COL.ceramicBlue, false, "y");

    // warm pendant light mid-hall
    B(out, 0, 2.85, -0.5, 0.02, 0.3, 0.02, COL.ironRust, false);
    CY(out, 0, 2.62, -0.5, 0.05, 0.16, COL.bulbWarm, true, "y");

    return out;
  }

  function buildLiving() {
    var out = { spawn: { x: 0, z: 2.9, yaw: 0 }, ambient: [0.3, 0.27, 0.26], fogNear: 8, fogFar: 25, colliders: [], decor: [], props: [] };
    addShell(out, 0, 0, 4.0, 3.8, 3.0, 0.3, {
      wallColor: COL.wallBlue, floorColor: COL.floor,
      wainscot: COL.wainscot, chairRail: COL.chairRail,
      planks: { color: COL.plank, spacing: 0.5, dir: "z" }
    });

    // window on the north wall with curtains
    addWindow(out, 2.2, 2.0, -3.82, 1.7, 1.5, "z", { curtainW: 0.28, curtain: COL.curtain });

    addRug(out, 0.2, 0.6, 3.4, 2.6, COL.rugBlue, COL.rugGold);

    // sofa facing the hearth
    addSofa(out, -2.3, 2.9, 1.75, 1.0, { color: COL.sofa });

    // coffee table in front of the sofa
    addTable(out, -1.1, 1.2, 1.2, 0.8, 0.4);
    B(out, -1.1, 0.47, 1.2, 0.5, 0.06, 0.4, COL.book, false);

    // armchairs
    addChair(out, -3.2, -0.9, COL.woodDark);
    addChair(out, -1.4, -1.4, COL.woodDark);

    // bookshelf on the west wall
    addCabinet(out, -3.92, -0.4, 0.55, 1.9, 2.4, "e", { kind: "bookshelf", body: COL.woodDark, top: COL.wood, rows: 4 });

    // fireplace on the north wall with a warm hearth
    B(out, 0.4, 0.75, -3.75, 1.6, 1.5, 0.3, COL.frame, false);
    B(out, 0.4, 0.62, -3.5, 1.0, 0.85, 0.2, COL.dark, false);
    B(out, 0.4, 0.16, -3.55, 0.8, 0.3, 0.1, COL.warm, true);
    C(out, 0.4, -3.75, 1.6, 0.3);
    B(out, -0.05, 1.55, -3.5, 0.5, 0.06, 0.18, COL.wood, false);
    B(out, -0.22, 1.62, -3.5, 0.12, 0.16, 0.12, COL.bulb, true);

    // floor lamp (story prop kept reachable)
    out.props.push(storyProp("lamp_living", 3.5, 0.9, 1.0, 0.18, 1.8, 0.18, COL.warmDim, false));
    B(out, 3.5, 0.02, 1.0, 1.3, 0.03, 1.3, COL.lampPool, true);

    // painting (story prop) framed on the north wall
    var painting = storyProp("painting", -1.2, 1.6, -3.76, 0.1, 0.7, 0.55, COL.warmDim, false);
    out.props.push(painting);
    frameProp(out, painting, "z", COL.frame);

    addDoorProp(out, storyProp("door_kitchen", 3.96, 1.15, -1.4, 0.16, 2.2, 1.2, COL.door, false), "x");
    addDoorProp(out, storyProp("door_study", -3.96, 1.15, -1.4, 0.16, 2.2, 1.2, COL.door, false), "x");
    addDoorProp(out, navDoor("hallway", "Return to the hallway", 0, 1.15, 3.76, 1.3, 2.3, 0.16), "z");

    return out;
  }

  function buildKitchen() {
    var out = { spawn: { x: 0, z: 2.6, yaw: 0 }, ambient: [0.28, 0.27, 0.28], fogNear: 8, fogFar: 23, colliders: [], decor: [], props: [] };
    addShell(out, 0, 0, 3.6, 3.4, 2.9, 0.3, {
      wallColor: COL.wallpaper, floorColor: COL.floorCool,
      wainscot: COL.wainscot,
      planks: { color: COL.plank, spacing: 0.5, dir: "x" }
    });

    // window over the sink on the west wall
    addWindow(out, -3.62, 1.95, -1.6, 1.3, 1.15, "x", { curtainW: 0.2, curtain: COL.curtain });

    // west counter with sink and stovetop
    addCounter(out, -2.95, -0.6, 0.85, 2.3, 0.92);
    B(out, -2.6, 0.97, -1.5, 0.35, 0.04, 0.35, COL.glass, true);
    B(out, -2.6, 0.97, -0.2, 0.28, 0.04, 0.28, COL.iron, false);

    // central island
    addCounter(out, 0.8, 1.0, 1.5, 1.0, 0.95);

    // stools beside the island
    B(out, 0.8, 0.5, 0.1, 0.42, 0.55, 0.42, COL.wood, false);
    C(out, 0.8, 0.1, 0.42, 0.42);

    // fridge against the east wall
    addCabinet(out, 3.4, 1.9, 0.9, 0.85, 2.0, "w", { body: COL.woodDark, top: COL.woodDark, accent: COL.brass });

    // pantry against the south-east corner
    addCabinet(out, 1.9, 2.55, 0.55, 0.55, 1.8, "n", { body: COL.woodDark, top: COL.wood });

    // calendar (story prop) framed on the north wall
    var calendar = storyProp("calendar", -0.8, 1.55, -3.36, 0.08, 0.5, 0.38, COL.paper, false);
    out.props.push(calendar);
    frameProp(out, calendar, "z", COL.frame);

    addDoorProp(out, storyProp("back_door", 3.56, 1.15, 0.6, 0.16, 2.2, 1.2, COL.doorDark, false), "x", COL.doorDark);
    addDoorProp(out, navDoor("living", "Return to the living room", 0, 1.15, 3.36, 1.3, 2.3, 0.16), "z");

    return out;
  }

  function buildStudy() {
    var out = { spawn: { x: 0, z: 2.4, yaw: 0 }, ambient: [0.26, 0.28, 0.34], fogNear: 8, fogFar: 25, colliders: [], decor: [], props: [] };
    addShell(out, 0, 0, 4.2, 3.4, 3.0, 0.3, {
      wallColor: COL.wallBlue, floorColor: COL.floor,
      wainscot: COL.wainscot, chairRail: COL.chairRail,
      planks: { color: COL.plank, spacing: 0.5, dir: "z" }
    });

    // desk against the north wall (notebook and drawer stay reachable)
    B(out, -0.6, 0.4, -2.7, 2.4, 0.8, 0.9, COL.woodDark, false);
    B(out, -0.6, 0.82, -2.7, 2.5, 0.04, 0.95, COL.wood, false);
    B(out, -1.35, 0.5, -2.23, 0.45, 0.28, 0.02, COL.wood, false);
    B(out, 0.15, 0.5, -2.23, 0.45, 0.28, 0.02, COL.wood, false);
    C(out, -0.6, -2.7, 2.4, 0.9);

    // desk lamp (warm) on the desk corner
    addLamp(out, -1.7, -2.4, 0.82, 0.5);

    // notebook and interactive drawer
    out.props.push(storyProp("notebook", -0.6, 0.86, -2.7, 0.4, 0.05, 0.3, COL.paper, false));
    out.props.push(storyProp("drawer", -0.6, 0.55, -2.24, 0.7, 0.18, 0.12, COL.wood, true));

    // bookcase on the west wall
    addCabinet(out, -3.9, 0.6, 0.55, 2.0, 2.4, "e", { kind: "bookshelf", body: COL.woodDark, top: COL.wood, rows: 5 });

    // armchair and side table
    addChair(out, -2.0, 0.2, COL.woodDark);
    addTable(out, -0.5, 0.4, 0.7, 0.7, 0.42);
    B(out, -0.5, 0.47, 0.4, 0.4, 0.05, 0.3, COL.book, false);

    addRug(out, 0.6, 1.4, 2.6, 1.6, COL.rugBlue, COL.rugGold);

    // photo wall (story prop) framed on the east wall
    var pw = storyProp("photo_wall", 4.16, 1.6, -0.5, 0.1, 0.7, 1.0, COL.paper, false);
    out.props.push(pw);
    frameProp(out, pw, "x", COL.frame);

    addDoorProp(out, storyProp("door_living_back", 0, 1.15, 3.36, 1.3, 2.2, 0.16, COL.door, false), "z");

    return out;
  }

  function buildBasement() {
    var out = { spawn: { x: 0, z: 4.0, yaw: 0 }, ambient: [0.14, 0.14, 0.17], fogNear: 5, fogFar: 17, colliders: [], decor: [], props: [] };
    addShell(out, 0, 0, 3.4, 4.6, 2.7, 0.3, {
      wallColor: COL.wallDim, floorColor: COL.floorFinal, ceilingColor: COL.dark
    });

    // boiler / storage bulk
    B(out, 0, 0.7, 3.2, 2.0, 1.4, 1.4, COL.iron, false);
    B(out, 0, 0.3, 2.6, 1.7, 0.6, 0.8, COL.dark, false);
    C(out, 0, 3.2, 2.0, 1.4);

    // hanging bulb (unlit warm point)
    B(out, 0, 2.6, 0.2, 0.4, 0.2, 0.4, COL.warm, true);

    // storage shelves on the east wall
    B(out, 3.25, 1.0, -1.0, 0.4, 2.0, 0.4, COL.woodDark, false);
    B(out, 3.25, 1.0, 0.2, 0.4, 2.0, 0.4, COL.woodDark, false);
    B(out, 3.25, 1.05, -0.4, 0.5, 0.04, 2.4, COL.wood, false);
    C(out, 3.25, -0.4, 0.4, 2.4);

    // crates scattered near the south-west
    B(out, -2.2, 0.25, 2.6, 0.6, 0.5, 0.6, COL.wood, false);
    B(out, -1.7, 0.25, 2.0, 0.6, 0.5, 0.6, COL.wood, false);
    B(out, -2.0, 0.25, 1.2, 0.5, 0.5, 0.5, COL.woodDark, false);
    C(out, -2.0, 2.0, 1.4, 1.6);

    // stairs (story prop) kept
    out.props.push(storyProp("steps_basement", -1.2, 1.2, 2.9, 1.4, 1.2, 0.7, COL.wallDim, false));

    // the last door, iron and ominous, with light leaking underneath
    var lastDoor = storyProp("last_door", 0, 1.2, -4.56, 1.5, 2.4, 0.18, COL.iron, false);
    out.props.push(lastDoor);
    doorFrame(out, 0, 1.2, -4.56, 1.5, 2.4, "z", COL.iron);
    B(out, 0, 0.04, -4.4, 1.2, 0.04, 0.9, COL.moonBeam, true);

    out.props.push(navDoor("hallway", "Climb back to the hallway", 0, 1.0, 4.56, 1.6, 2.0, 0.16));

    return out;
  }

  function buildFinal() {
    var out = { spawn: { x: 0, z: 1.6, yaw: 0 }, ambient: [0.16, 0.14, 0.16], fogNear: 4, fogFar: 13, colliders: [], decor: [], props: [] };
    addShell(out, 0, 0, 2.6, 2.6, 2.6, 0.3, {
      wallColor: COL.wallFinal, floorColor: COL.floorFinal, ceilingColor: COL.dark,
      wainscot: COL.redDim, chairRail: COL.redDim
    });

    // cold moonlight shaft across the floor
    B(out, 0.6, 0.02, 0.4, 1.3, 0.04, 0.9, COL.moonBeam, true);

    // tall mirror on the north wall (focal point)
    var mirror = { x: 0, y: 1.35, z: -2.56, sx: 0.9, sy: 1.8, sz: 0.09 };
    B(out, 0, 1.35, -2.56, 0.9, 1.8, 0.09, COL.moon, true);
    frameProp(out, mirror, "z", COL.frame);

    // single chair facing the mirror
    addChair(out, 0, -0.9, COL.woodDark);

    // toppled chair
    B(out, 1.1, 0.2, 0.8, 0.4, 0.2, 0.8, COL.woodDark, false);
    C(out, 1.1, 0.8, 0.8, 0.4);

    // the only warm accent in the cold room
    B(out, -1.2, 0.05, -1.4, 0.3, 0.1, 0.3, COL.warm, true);
    B(out, -1.2, 0.02, -1.4, 0.9, 0.03, 0.9, COL.lampPool, true);

    return out;
  }

  var ROOMS = {
    bedroom: buildBedroom,
    hallway: buildHallway,
    living: buildLiving,
    kitchen: buildKitchen,
    study: buildStudy,
    basement: buildBasement,
    final: buildFinal
  };

  /* ==========================================================================
     DOM overlays
     ======================================================================== */
  function createOverlays() {
    var stage = document.getElementById("stage");
    if (!stage) { return false; }

    canvas = document.createElement("canvas");
    canvas.id = "world-canvas";
    canvas.setAttribute("aria-hidden", "true");
    canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;z-index:5;display:block;cursor:crosshair;";
    stage.appendChild(canvas);

    promptEl = document.createElement("div");
    promptEl.id = "interact-prompt-3d";
    promptEl.style.cssText = "position:absolute;left:50%;bottom:9%;transform:translateX(-50%);z-index:6;pointer-events:none;padding:0.5rem 0.9rem;font-family:inherit;font-size:0.78rem;letter-spacing:0.14em;color:#e3b877;background:rgba(10,11,13,0.78);border:1px solid rgba(201,154,91,0.35);border-radius:2px;text-transform:uppercase;";
    promptEl.hidden = true;
    stage.appendChild(promptEl);

    hintEl = document.createElement("div");
    hintEl.id = "tlr3d-hint";
    hintEl.style.cssText = "position:absolute;left:50%;top:8%;transform:translateX(-50%);z-index:6;pointer-events:none;padding:0.4rem 0.8rem;font-family:inherit;font-size:0.66rem;letter-spacing:0.22em;color:#9aa1ab;background:rgba(10,11,13,0.7);border:1px solid rgba(44,49,56,0.9);border-radius:2px;text-transform:uppercase;";
    hintEl.textContent = isTouch
      ? "Left drag to move - right drag to look - tap prompt to examine"
      : "Click to look around - WASD move - E examine - Esc cursor";
    stage.appendChild(hintEl);

    crosshairEl = document.createElement("div");
    crosshairEl.id = "tlr3d-crosshair";
    crosshairEl.style.cssText = "position:absolute;left:50%;top:50%;width:5px;height:5px;margin:-3px 0 0 -3px;z-index:6;pointer-events:none;border-radius:50%;background:rgba(227,184,119,0.85);box-shadow:0 0 6px rgba(0,0,0,0.8);";
    stage.appendChild(crosshairEl);

    createTouchControls();

    return true;
  }

  function createTouchControls() {
    if (!isTouch) { return; }
    var stage = canvas.parentNode;
    if (!stage) { return; }

    joyZone = document.createElement("div");
    joyZone.className = "tlr3d-touch tlr3d-joy-zone";
    joyZone.style.cssText = "position:absolute;left:0;top:0;bottom:0;width:45%;z-index:6;touch-action:none;";
    stage.appendChild(joyZone);

    lookZone = document.createElement("div");
    lookZone.className = "tlr3d-touch tlr3d-look-zone";
    lookZone.style.cssText = "position:absolute;right:0;top:0;bottom:0;width:55%;z-index:6;touch-action:none;";
    stage.appendChild(lookZone);

    joyBase = document.createElement("div");
    joyBase.className = "tlr3d-joystick";
    joyBase.style.cssText = "position:absolute;width:112px;height:112px;margin:-56px 0 0 -56px;border-radius:50%;border:1px solid rgba(227,184,119,0.35);background:rgba(10,11,13,0.28);z-index:7;pointer-events:none;opacity:0;transition:opacity 0.15s ease;";
    stage.appendChild(joyBase);

    joyKnob = document.createElement("div");
    joyKnob.className = "tlr3d-joystick-knob";
    joyKnob.style.cssText = "position:absolute;left:50%;top:50%;width:48px;height:48px;border-radius:50%;background:rgba(227,184,119,0.75);box-shadow:0 0 12px rgba(0,0,0,0.6);z-index:8;pointer-events:none;transform:translate(-50%,-50%) translate(0px,0px);";
    joyBase.appendChild(joyKnob);

    var joyId = null;
    var joyOrigin = null;
    var joyRadius = 48;

    function joyStart(e) {
      var rect = stage.getBoundingClientRect();
      var sx = e.clientX - rect.left;
      var sy = e.clientY - rect.top;
      joyId = e.pointerId;
      joyOrigin = { x: sx, y: sy };
      joyBase.style.left = sx + "px";
      joyBase.style.top = sy + "px";
      joyBase.style.opacity = "1";
      joyKnob.style.transform = "translate(-50%,-50%) translate(0px,0px)";
    }

    function joyMove(e) {
      if (!joyOrigin || e.pointerId !== joyId) { return; }
      if (dialogueOpen || panelOpen) { joyEnd(); return; }
      var rect = stage.getBoundingClientRect();
      var sx = e.clientX - rect.left;
      var sy = e.clientY - rect.top;
      var dx = sx - joyOrigin.x;
      var dy = sy - joyOrigin.y;
      var len = Math.sqrt(dx * dx + dy * dy);
      var nx = len > 0.0001 ? dx / len : 0;
      var ny = len > 0.0001 ? dy / len : 0;
      var cl = len > joyRadius ? joyRadius : len;
      var cx = nx * cl;
      var cy = ny * cl;
      joyKnob.style.transform = "translate(-50%,-50%) translate(" + cx + "px," + cy + "px)";
      touchStrafe = nx * (cl / joyRadius);
      touchForward = -ny * (cl / joyRadius);
    }

    function joyEnd() {
      joyId = null;
      joyOrigin = null;
      if (joyBase) { joyBase.style.opacity = "0"; }
      if (joyKnob) { joyKnob.style.transform = "translate(-50%,-50%) translate(0px,0px)"; }
      touchStrafe = 0;
      touchForward = 0;
    }

    function joyRelease(e) {
      if (e.pointerId === joyId) { joyEnd(); }
    }

    joyZone.addEventListener("pointerdown", function (e) {
      if (!active || dialogueOpen || panelOpen) { return; }
      e.preventDefault();
      try { joyZone.setPointerCapture(e.pointerId); } catch (err) {}
      joyStart(e);
    });
    joyZone.addEventListener("pointermove", joyMove);
    joyZone.addEventListener("pointerup", joyRelease);
    joyZone.addEventListener("pointercancel", joyRelease);

    var lookId = null;
    var lookLast = null;

    lookZone.addEventListener("pointerdown", function (e) {
      if (!active || dialogueOpen || panelOpen) { return; }
      e.preventDefault();
      try { lookZone.setPointerCapture(e.pointerId); } catch (err) {}
      lookId = e.pointerId;
      lookLast = { x: e.clientX, y: e.clientY };
    });
    lookZone.addEventListener("pointermove", function (e) {
      if (e.pointerId !== lookId || !lookLast) { return; }
      if (dialogueOpen || panelOpen) { lookId = null; lookLast = null; return; }
      e.preventDefault();
      var sens = 0.005;
      var dx = e.clientX - lookLast.x;
      var dy = e.clientY - lookLast.y;
      lookLast = { x: e.clientX, y: e.clientY };
      player.yaw += dx * sens;
      player.pitch -= dy * sens;
      var lim = 1.35;
      if (player.pitch > lim) { player.pitch = lim; }
      if (player.pitch < -lim) { player.pitch = -lim; }
    });
    function lookRelease(e) {
      if (e.pointerId === lookId) { lookId = null; lookLast = null; }
    }
    lookZone.addEventListener("pointerup", lookRelease);
    lookZone.addEventListener("pointercancel", lookRelease);

    if (promptEl) {
      promptEl.style.pointerEvents = "auto";
      promptEl.style.cursor = "pointer";
      promptEl.style.zIndex = "7";
      promptEl.addEventListener("click", function () {
        if (!active || dialogueOpen || panelOpen || !activeProp) { return; }
        var p = activeProp;
        if (p.kind === "story") { bridge.interact(p.objectId); }
        else if (p.kind === "nav") { bridge.enterRoom(p.target); }
      });
    }

    // Dedicated touch interaction button, wired to the same interact path.
    actionBtn = document.createElement("button");
    actionBtn.type = "button";
    actionBtn.className = "tlr3d-action-btn";
    actionBtn.setAttribute("aria-label", "Interact");
    actionBtn.style.cssText = "position:absolute;right:16px;bottom:max(18px,env(safe-area-inset-bottom));width:76px;height:76px;border-radius:50%;border:1px solid rgba(201,154,91,0.45);background:rgba(10,11,13,0.62);color:#e3b877;font-family:inherit;font-size:0.7rem;letter-spacing:0.06em;text-transform:uppercase;z-index:8;touch-action:manipulation;";
    actionBtn.hidden = true;
    actionBtn.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      onTouchAction();
    });
    stage.appendChild(actionBtn);
  }

  function dispose() {
    exitLock();
    active = false;
    bridge.set3DActive(false);
    if (canvas && canvas.parentNode) { canvas.parentNode.removeChild(canvas); }
    if (promptEl && promptEl.parentNode) { promptEl.parentNode.removeChild(promptEl); }
    if (hintEl && hintEl.parentNode) { hintEl.parentNode.removeChild(hintEl); }
    if (crosshairEl && crosshairEl.parentNode) { crosshairEl.parentNode.removeChild(crosshairEl); }
    if (joyZone && joyZone.parentNode) { joyZone.parentNode.removeChild(joyZone); }
    if (lookZone && lookZone.parentNode) { lookZone.parentNode.removeChild(lookZone); }
    if (joyBase && joyBase.parentNode) { joyBase.parentNode.removeChild(joyBase); }
    if (actionBtn && actionBtn.parentNode) { actionBtn.parentNode.removeChild(actionBtn); }
    canvas = null; promptEl = null; hintEl = null; crosshairEl = null; actionBtn = null;
    joyZone = null; lookZone = null; joyBase = null; joyKnob = null;
  }

  /* ==========================================================================
     WebGL setup
     ======================================================================== */
  function compileShader(type, src) {
    var sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      try { console.warn("TLR3D shader error:", gl.getShaderInfoLog(sh)); } catch (e) {}
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  }

  function initGL() {
    var attrs = { antialias: true, depth: true, alpha: false, premultipliedAlpha: false };
    try {
      gl = canvas.getContext("webgl", attrs) || canvas.getContext("experimental-webgl", attrs);
    } catch (e) {
      gl = null;
    }
    if (!gl) { return false; }

    gl.clearColor(0.03, 0.035, 0.045, 1.0);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);

    var vs = compileShader(gl.VERTEX_SHADER, VERT);
    var fs = compileShader(gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) { return false; }

    program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      try { console.warn("TLR3D program error:", gl.getProgramInfoLog(program)); } catch (e) {}
      return false;
    }

    posLoc = gl.getAttribLocation(program, "aPos");
    nrmLoc = gl.getAttribLocation(program, "aNormal");
    projLoc = gl.getUniformLocation(program, "uProj");
    viewLoc = gl.getUniformLocation(program, "uView");
    modelLoc = gl.getUniformLocation(program, "uModel");
    colorLoc = gl.getUniformLocation(program, "uColor");
    lightLoc = gl.getUniformLocation(program, "uLightDir");
    lightColorLoc = gl.getUniformLocation(program, "uLightColor");
    fillDirLoc = gl.getUniformLocation(program, "uFillDir");
    fillColorLoc = gl.getUniformLocation(program, "uFillColor");
    camPosLoc = gl.getUniformLocation(program, "uCameraPos");
    ambientLoc = gl.getUniformLocation(program, "uAmbient");
    fogColorLoc = gl.getUniformLocation(program, "uFogColor");
    fogNearLoc = gl.getUniformLocation(program, "uFogNear");
    fogFarLoc = gl.getUniformLocation(program, "uFogFar");
    unlitLoc = gl.getUniformLocation(program, "uUnlit");

    mesh = buildCubeMesh(gl);
    cylMesh = buildCylinderMesh(gl, 14);
    return true;
  }

  /* ==========================================================================
     Gameplay helpers
     ======================================================================== */
  function buildRoom(roomId) {
    var builder = ROOMS[roomId];
    if (!builder) { return; }
    currentRoomId = roomId;
    roomData = builder();
    player.x = roomData.spawn.x;
    player.z = roomData.spawn.z;
    player.yaw = roomData.spawn.yaw || 0;
    player.pitch = 0;
    activeProp = null;
    if (promptEl) { promptEl.hidden = true; }
  }

  function start3D(roomId) {
    if (!gl) { return; }
    active = true;
    bridge.set3DActive(true);
    if (canvas) { canvas.style.display = "block"; }
    if (isTouch && joyZone) { joyZone.style.display = "block"; }
    if (isTouch && lookZone) { lookZone.style.display = "block"; }
    buildRoom(roomId);
    updateHint();
  }

  function stop3D() {
    active = false;
    bridge.set3DActive(false);
    exitLock();
    if (canvas) { canvas.style.display = "none"; }
    if (hintEl) { hintEl.hidden = true; }
    if (promptEl) { promptEl.hidden = true; }
    if (crosshairEl) { crosshairEl.hidden = true; }
    if (actionBtn) { actionBtn.hidden = true; }
    activeProp = null;
    currentRoomId = null;
    roomData = null;
  }

  function exitLock() {
    if (!locked) { return; }
    try {
      if (document.exitPointerLock) { document.exitPointerLock(); }
      else if (document.webkitExitPointerLock) { document.webkitExitPointerLock(); }
    } catch (e) {}
  }

  function requestLock() {
    if (!active || locked || !canvas) { return; }
    try {
      if (canvas.requestPointerLock) { canvas.requestPointerLock(); }
      else if (canvas.webkitRequestPointerLock) { canvas.webkitRequestPointerLock(); }
    } catch (e) {}
  }

  function updateHint() {
    if (!hintEl || !crosshairEl) { return; }
    hintEl.hidden = !(active && !locked && !dialogueOpen && !panelOpen);
    crosshairEl.hidden = !(active && locked);
    updateActionButton();
  }

  function movePlayer(dx, dz) {
    if (!roomData) { player.x += dx; player.z += dz; return; }

    var nx = player.x + dx;
    for (var i = 0; i < roomData.colliders.length; i++) {
      var c = roomData.colliders[i];
      var minX = c.minX - PLAYER_RADIUS;
      var maxX = c.maxX + PLAYER_RADIUS;
      var minZ = c.minZ - PLAYER_RADIUS;
      var maxZ = c.maxZ + PLAYER_RADIUS;
      if (player.z > minZ && player.z < maxZ) {
        if (dx > 0 && player.x <= minX && nx > minX) { nx = minX; }
        else if (dx < 0 && player.x >= maxX && nx < maxX) { nx = maxX; }
      }
    }
    player.x = nx;

    var nz = player.z + dz;
    for (var j = 0; j < roomData.colliders.length; j++) {
      var c2 = roomData.colliders[j];
      var minX2 = c2.minX - PLAYER_RADIUS;
      var maxX2 = c2.maxX + PLAYER_RADIUS;
      var minZ2 = c2.minZ - PLAYER_RADIUS;
      var maxZ2 = c2.maxZ + PLAYER_RADIUS;
      if (player.x > minX2 && player.x < maxX2) {
        if (dz > 0 && player.z <= minZ2 && nz > minZ2) { nz = minZ2; }
        else if (dz < 0 && player.z >= maxZ2 && nz < maxZ2) { nz = maxZ2; }
      }
    }
    player.z = nz;
  }

  function update(dt) {
    if (!active) { return; }
    var mx = 0;
    var mz = 0;
    if (locked) {
      if (keys.KeyW || keys.ArrowUp) { mz -= 1; }
      if (keys.KeyS || keys.ArrowDown) { mz += 1; }
      if (keys.KeyD || keys.ArrowRight) { mx += 1; }
      if (keys.KeyA || keys.ArrowLeft) { mx -= 1; }
    }
    if (isTouch) {
      mx += touchStrafe;
      mz -= touchForward;
    }

    var len = Math.sqrt(mx * mx + mz * mz);
    if (len <= 0) { return; }
    mx /= len;
    mz /= len;

    // Forward (north, -Z at yaw 0) and right (east, +X at yaw 0).
    var fx = Math.sin(player.yaw);
    var fz = -Math.cos(player.yaw);
    var rx = Math.cos(player.yaw);
    var rz = Math.sin(player.yaw);
    var dx = (rx * mx + fx * (-mz)) * WALK_SPEED * dt;
    var dz = (rz * mx + fz * (-mz)) * WALK_SPEED * dt;
    movePlayer(dx, dz);
  }

  function updateInteraction() {
    activeProp = null;
    if (!roomData || !active) {
      if (promptEl) { promptEl.hidden = true; }
      updateActionButton();
      return;
    }

    var fx = Math.sin(player.yaw) * Math.cos(player.pitch);
    var fy = Math.sin(player.pitch);
    var fz = -Math.cos(player.yaw) * Math.cos(player.pitch);

    var best = null;
    var bestDist = INTERACT_RANGE;
    for (var i = 0; i < roomData.props.length; i++) {
      var p = roomData.props[i];
      var dx = p.x - player.x;
      var dy = p.y - EYE;
      var dz = p.z - player.z;
      var dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (dist > bestDist) { continue; }
      var inv = 1 / Math.max(dist, 0.0001);
      var dot = (fx * dx + fy * dy + fz * dz) * inv;
      if (dot < 0.32) { continue; }
      best = p;
      bestDist = dist;
    }

    activeProp = best;
    if (promptEl) {
      if (activeProp) {
        var label = activeProp.label || (activeProp.kind === "story" ? bridge.getObjectPrompt(activeProp.objectId) : "Look");
        promptEl.textContent = (isTouch ? "Tap " : "E - ") + label;
        promptEl.hidden = false;
      } else {
        promptEl.hidden = true;
      }
    }
    updateActionButton();
  }

  function shortLabel(label) {
    var s = String(label || "Use");
    s = s.replace(/^(Return to |Climb back to |Open |Examine |Read |Inspect )/i, "");
    if (s.length > 18) { s = s.substring(0, 17) + "..."; }
    return s;
  }

  function updateActionButton() {
    if (!actionBtn) { return; }
    var show = isTouch && active && !dialogueOpen && !panelOpen && !!activeProp;
    actionBtn.hidden = !show;
    if (show && activeProp) {
      var label = activeProp.label || (activeProp.kind === "story" ? bridge.getObjectPrompt(activeProp.objectId) : "Look");
      actionBtn.textContent = shortLabel(label);
    }
  }

  function onTouchAction() {
    if (!active || dialogueOpen || panelOpen || !activeProp) { return; }
    var p = activeProp;
    if (p.kind === "story") { bridge.interact(p.objectId); }
    else if (p.kind === "nav") { bridge.enterRoom(p.target); }
  }

  /* ==========================================================================
     Input handlers
     ======================================================================== */
  function onKeyDown(e) {
    if (!active) { return; }
    var code = e.code || e.key;

    if (code === "KeyW" || code === "ArrowUp" || code === "KeyS" || code === "ArrowDown" ||
        code === "KeyA" || code === "ArrowLeft" || code === "KeyD" || code === "ArrowRight") {
      keys[code] = true;
      if (code.indexOf("Arrow") === 0) { e.preventDefault(); }
    }

    if (code === "KeyE" || code === "e" || code === "E") {
      if (!dialogueOpen && !panelOpen && activeProp) {
        var p = activeProp;
        if (p.kind === "story") { bridge.interact(p.objectId); }
        else if (p.kind === "nav") { bridge.enterRoom(p.target); }
      }
      return;
    }

    if (code === "Enter") {
      if (!locked && !dialogueOpen && !panelOpen) { requestLock(); }
    }
  }

  function onKeyUp(e) {
    var code = e.code || e.key;
    keys[code] = false;
  }

  function onMouseMove(e) {
    if (!active || !locked) { return; }
    var sens = 0.0022;
    player.yaw += e.movementX * sens;
    player.pitch -= e.movementY * sens;
    var lim = 1.35;
    if (player.pitch > lim) { player.pitch = lim; }
    if (player.pitch < -lim) { player.pitch = -lim; }
  }

  function onPointerLockChange() {
    locked = (document.pointerLockElement === canvas) || (document.webkitPointerLockElement === canvas);
    updateHint();
  }

  function onBlur() {
    keys = Object.create(null);
  }

  function onCanvasClick() {
    if (active && !locked && !dialogueOpen && !panelOpen) { requestLock(); }
  }

  function watchPanels() {
    var backdrop = document.getElementById("panel-backdrop");
    if (!backdrop) { return; }
    var update = function () {
      panelOpen = !backdrop.hidden;
      if (panelOpen) { exitLock(); }
      updateHint();
    };
    if (window.MutationObserver) {
      var obs = new MutationObserver(update);
      obs.observe(backdrop, { attributes: true, attributeFilter: ["hidden"] });
    }
    update();
  }

  /* ==========================================================================
     Render loop
     ======================================================================== */
  function render() {
    var w = canvas.clientWidth || canvas.width || 1;
    var h = canvas.clientHeight || canvas.height || 1;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
    }

    var proj = perspective(1.05, w / h, 0.1, 60.0);

    var fx = Math.sin(player.yaw) * Math.cos(player.pitch);
    var fy = Math.sin(player.pitch);
    var fz = -Math.cos(player.yaw) * Math.cos(player.pitch);
    var eye = [player.x, EYE, player.z];
    var view = lookAt(eye, [eye[0] + fx, eye[1] + fy, eye[2] + fz], [0, 1, 0]);

    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // Cool moonlight key against a warm practical fill (opposite, low).
    var lightDir = norm3([-0.5, 0.72, -0.55]);
    var lightColor = [0.52, 0.62, 0.82];
    var fillDir = norm3([0.45, -0.45, 0.6]);
    var fillColor = [0.72, 0.52, 0.28];
    var ambient = roomData ? roomData.ambient : [0.3, 0.3, 0.35];
    var fogNear = roomData ? roomData.fogNear : 8;
    var fogFar = roomData ? roomData.fogFar : 24;

    gl.useProgram(program);
    gl.uniformMatrix4fv(projLoc, false, proj);
    gl.uniformMatrix4fv(viewLoc, false, view);
    gl.uniform3fv(lightLoc, lightDir);
    gl.uniform3fv(lightColorLoc, lightColor);
    gl.uniform3fv(fillDirLoc, fillDir);
    gl.uniform3fv(fillColorLoc, fillColor);
    gl.uniform3fv(camPosLoc, eye);
    gl.uniform3fv(ambientLoc, ambient);
    gl.uniform3fv(fogColorLoc, [0.03, 0.033, 0.048]);
    gl.uniform1f(fogNearLoc, fogNear);
    gl.uniform1f(fogFarLoc, fogFar);

    var items = roomData ? roomData.decor.concat(roomData.props) : [];
    var curMesh = null;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var m = (it.mesh === "cyl") ? cylMesh : mesh;
      if (m !== curMesh) {
        gl.bindBuffer(gl.ARRAY_BUFFER, m.vbo);
        gl.enableVertexAttribArray(posLoc);
        gl.vertexAttribPointer(posLoc, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, m.nbo);
        gl.enableVertexAttribArray(nrmLoc);
        gl.vertexAttribPointer(nrmLoc, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.ibo);
        curMesh = m;
      }
      gl.uniformMatrix4fv(modelLoc, false, modelMatrix(it.x, it.y, it.z, it.sx, it.sy, it.sz, it.rx, it.ry, it.rz));
      gl.uniform3fv(colorLoc, it.color);
      gl.uniform1f(unlitLoc, it.unlit ? 1.0 : 0.0);
      gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_SHORT, 0);
    }
  }

  function loop(now) {
    requestAnimationFrame(loop);
    if (!active || !gl) { return; }
    var dt = (now - lastTime) / 1000;
    if (!(dt > 0)) { dt = 0.016; }
    if (dt > 0.05) { dt = 0.05; }
    lastTime = now;
    update(dt);
    updateInteraction();
    render();
  }

  /* ==========================================================================
     Boot
     ======================================================================== */
  function init() {
    if (!document.getElementById("stage")) { return; }
    if (!createOverlays()) { return; }
    if (!initGL()) { dispose(); return; }

    watchPanels();
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("pointerlockchange", onPointerLockChange);
    document.addEventListener("webkitpointerlockchange", onPointerLockChange);
    window.addEventListener("blur", onBlur);
    canvas.addEventListener("click", onCanvasClick);
    canvas.addEventListener("webglcontextlost", function (e) {
      e.preventDefault();
      dispose();
    }, false);

    bridge.onRoomChange(function (roomId) { if (active) { buildRoom(roomId); } });
    bridge.onStarted(function (roomId) { start3D(roomId); });
    bridge.onDialogue(function (open) {
      dialogueOpen = open;
      if (open) { exitLock(); }
      updateHint();
    });
    bridge.onStopped(function () { stop3D(); });

    if (bridge.isStarted() && bridge.getRoom()) {
      start3D(bridge.getRoom());
    }

    canvas.style.display = "none";
    hintEl.hidden = true;
    promptEl.hidden = true;
    crosshairEl.hidden = true;

    lastTime = performance.now();
    requestAnimationFrame(loop);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
