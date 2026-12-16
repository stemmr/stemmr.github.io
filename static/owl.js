// A small owl on a branch, modelled in 3D and drawn as a grid of small marks.
//
// Two passes. The first renders the owl into a tiny image with one pixel per
// character cell: its ink, how heavy it is, and which way the feathers run there.
// The second fills each cell with one mark that leans the same way as the feather
// beneath it. Marks never leave their cell; the flow comes from waves of angle and
// light that pass through the grid.
//
// There are two looks, set by `owl` in content/site.toml:
//   characters  real ASCII characters, swinging \ ( | ) / and back
//   strokes     short strokes that turn smoothly, in a finer grid
// And two scenes, set by `scene`:
//   branch      the owl on a short branch, on bare paper
//   canopy      the branch crosses the whole page, among leaves
//
// Scene units: the stage is 148 by 100 and the owl sits at x = 50. x runs right,
// y runs down, and z comes toward the viewer.
//
// The idea of marks that turn with what they draw comes from github.com/yusen-dev/living-ascii.

const VERTEX = `#version 300 es
void main() {
  vec2 corner = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(corner, 0.0, 1.0);
}`;

const OWL = `#version 300 es
precision highp float;
uniform vec4 frame;     // scene position of the bottom left cell, and units per cell
uniform float canopy;   // 1 when the owl sits among leaves
uniform vec4 props[10];  // each artifact's position, size and lean; size 0 hides it
uniform vec4 rooms[10];  // the space leaves give each one: middle and half size
uniform float time, blink, fluff, breath, lean, arm, hand, grown;
uniform vec3 turned;   // head yaw, pitch and roll, in radians
uniform vec2 shifted;  // head movement right and down
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outWay;

const float PI = 3.14159265;
const vec3 LIGHT = vec3(-0.50, -0.62, 0.605);
const vec3 NECK = vec3(50.0, 47.0, 0.0);
const vec3 EYE = vec3(8.6, -13.4, 13.3);
const int HEAD = 1, BODY = 2, EYES = 3, BEAK = 4, BRANCH = 5, TOES = 6, CLAWS = 7;
mat3 toHead;

// --- Noise and shapes ---

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  return noise(p) * 0.55 + noise(p * 2.1 + 7.0) * 0.3 + noise(p * 4.3 + 3.0) * 0.15;
}
float ellipsoid(vec3 p, vec3 r) {
  float a = length(p / r), b = length(p / (r * r));
  return a * (a - 1.0) / b;
}
float capsule(vec3 p, vec3 a, vec3 b, float ra, float rb) {
  vec3 d = b - a;
  float t = clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0);
  return length(p - a - d * t) - mix(ra, rb, t);
}
// Depth inside a flat line that tapers from ra to rb.
float taper(vec2 p, vec2 a, vec2 b, float ra, float rb) {
  vec2 d = b - a;
  float t = clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0);
  return mix(ra, rb, t) - length(p - a - d * t);
}
float join(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

// --- The model ---

vec3 headPoint(vec3 p) { return toHead * (p - NECK - vec3(shifted, 0.0)); }

float headShape(vec3 q) {
  float ax = abs(q.x);
  vec3 m = vec3(ax, q.yz);
  float d = ellipsoid(q - vec3(0.0, -14.0, -1.0), vec3(22.5, 18.0, 18.5));
  // Two shallow dishes around the eyes, with a ridge between them.
  d = -join(-d, length(m - vec3(9.6, -12.6, 32.0)) - 16.8, 3.0);
  // Brows: these overhang the eyes and keep them in shadow.
  d = join(d, capsule(m, vec3(2.2, -13.5, 17.2), vec3(13.5, -21.5, 12.6), 1.7, 1.5), 2.6);
  return d;
}
float beakShape(vec3 q) {
  q.x *= 1.25;
  return min(capsule(q, vec3(0.0, -11.2, 16.4), vec3(0.0, -7.2, 19.4), 1.5, 1.7),
             capsule(q, vec3(0.0, -7.2, 19.4), vec3(0.0, -3.6, 18.4), 1.7, 0.4));
}
float eyeShape(vec3 q) { return length(vec3(abs(q.x), q.yz) - EYE) - 4.1; }

float bodyShape(vec3 p) {
  p.x -= 50.0 + lean * (88.0 - p.y) * 0.1;
  float d = ellipsoid(p - vec3(0.0, 65.0, -1.0), vec3(19.5, 25.0, 17.5) + breath);
  d = join(d, ellipsoid(p - vec3(0.0, 57.0, 2.5), vec3(19.0, 15.5, 15.5) + breath), 8.0);
  return d - fluff * (1.6 + noise(p.xy * 0.45) * 1.6);
}
float branchMiddle(float x) { return 91.0 - (x - 50.0) * 0.085 + sin(x * 0.09) * 1.2; }
float branchShape(vec3 p) {
  float girth = clamp(mix(4.7, 3.5, (p.x + 15.0) / 130.0), 2.2, 6.4);
  float knots = (fbm(vec2(p.x * 0.17, 3.0)) - 0.5) * 2.6 + exp(-pow((p.x - 20.0) * 0.16, 2.0)) * 1.2;
  float around = atan(p.y - branchMiddle(p.x), p.z);
  float bark = (fbm(vec2(p.x * 0.2, around * 2.6)) - 0.5) * 2.2;
  float d = length(vec2(p.y - branchMiddle(p.x), p.z)) - girth - knots - bark;
  d = max(d, abs(p.x - 50.0) - (canopy > 0.5 ? 999.0 : 60.0) + noise(p.yz * 0.8) * 3.0);
  return join(d, capsule(p, vec3(86.0, 87.0, 1.0), vec3(95.0, 75.0, 4.0), 2.3, 1.3) - bark * 0.4, 2.5) * 0.75;
}
vec2 feetShape(vec3 p) { // toes, claws
  float foot = p.x < 50.0 ? -1.0 : 1.0;
  vec3 q = p - vec3(50.0 + foot * 7.6, branchMiddle(50.0 + foot * 7.6), 0.0);
  float toe = clamp(floor(q.x / 3.1 + 0.5), -1.0, 1.0);
  q.x -= toe * 3.1 - (q.z - 4.0) * toe * 0.04;
  float toes = min(capsule(q, vec3(0.0, -7.0, 1.0), vec3(0.0, -4.4, 5.6), 1.75, 1.55),
                   capsule(q, vec3(0.0, -4.4, 5.6), vec3(0.0, -0.4, 7.0), 1.55, 1.2));
  float claws = min(capsule(q, vec3(0.0, -0.4, 7.4), vec3(0.0, 2.6, 7.6), 0.95, 0.6),
                    capsule(q, vec3(0.0, 2.6, 7.6), vec3(0.0, 4.8, 6.4), 0.6, 0.1));
  return vec2(toes, claws);
}

float scene(vec3 p) {
  vec3 q = headPoint(p);
  float d = join(headShape(q), bodyShape(p), 5.0);
  d = min(d, min(eyeShape(q), beakShape(q)));
  if (p.y > 70.0) {
    vec2 feet = feetShape(p);
    d = min(d, min(branchShape(p), min(feet.x, feet.y)));
  }
  return d;
}

int partAt(vec3 p) {
  vec3 q = headPoint(p);
  float ragged = (noise(p.xy * vec2(1.1, 0.5)) - 0.5) * 3.0;
  float best = headShape(q) + ragged;
  int part = HEAD;
  float d = bodyShape(p);
  if (d < best) { best = d; part = BODY; }
  best = min(best, headShape(q));
  d = eyeShape(q); if (d < best) { best = d; part = EYES; }
  d = beakShape(q); if (d < best) { best = d; part = BEAK; }
  if (p.y > 70.0) {
    d = branchShape(p); if (d < best) { best = d; part = BRANCH; }
    vec2 feet = feetShape(p);
    if (feet.x < best) { best = feet.x; part = TOES; }
    if (feet.y < best) part = CLAWS;
  }
  return part;
}

vec3 normalAt(vec3 p) {
  vec2 e = vec2(0.35, -0.35);
  return normalize(e.xyy * scene(p + e.xyy) + e.yyx * scene(p + e.yyx) + e.yxy * scene(p + e.yxy) + e.xxx * scene(p + e.xxx));
}
float shadowAt(vec3 p) {
  float lit = 1.0, t = 1.2;
  for (int i = 0; i < 14; i++) {
    float d = scene(p + LIGHT * t);
    lit = min(lit, 5.0 * d / t);
    if (lit < 0.02) break;
    t += clamp(d, 0.8, 4.0);
  }
  return clamp(lit, 0.0, 1.0);
}
float crevice(vec3 p, vec3 n) {
  float a = scene(p + n * 1.5) / 1.5, b = scene(p + n * 4.5) / 4.5;
  return clamp(0.25 + a * 0.35 + b * 0.5, 0.0, 1.0);
}

// --- Plumage ---

// A breeze. Neighboring tufts answer a moment apart.
float wind(vec2 p) {
  return sin(p.x * 0.1 + p.y * 0.06 - time * 1.3 + noise(p * 0.07) * 5.0) * 0.45
       + (noise(p * 0.2 + vec2(-time * 0.5, time * 0.2)) * 2.0 - 1.0) * 0.6;
}

// Overlapping feathers: x across (-1 to 1), y root to tip, a random id, and the
// shadow cast by the feather above.
vec4 feathers(vec2 q) {
  float row = floor(q.y), f = fract(q.y);
  for (int i = 0; i < 2; i++) {
    float r = row - 1.0 + float(i);
    float shift = mod(r, 2.0) * 0.5 + hash(vec2(r, 1.0)) * 0.3;
    float column = floor(q.x + shift);
    float x = (fract(q.x + shift) - 0.5) * 2.0;
    float id = hash(vec2(column, r) + 3.7);
    float tip = (0.45 + id * 0.4) * sqrt(max(0.0, 1.0 - x * x));
    if (i == 1) return vec4(x, f / 1.65, id, exp(-max(0.0, f - tip * 0.8) * 4.0));
    if (f < tip) return vec4(x, (f + 1.0) / 1.65, id, 0.0);
  }
  return vec4(0.0);
}

// Colors are amounts of four inks: cyan, magenta, yellow, black. Bare paper is zero.
const vec4 PAPER = vec4(0.0), BLACK = vec4(0.0, 0.0, 0.0, 0.95), RED = vec4(0.0, 0.84, 0.95, 0.0);
const vec4 ORANGE = vec4(0.0, 0.56, 0.95, 0.0), YELLOW = vec4(0.0, 0.26, 0.95, 0.0), GREEN = vec4(0.70, 0.0, 0.95, 0.0);
const vec4 CYAN = vec4(0.92, 0.0, 0.0, 0.0), VIOLET = vec4(0.62, 0.78, 0.0, 0.18);

vec4 headInk(vec3 q, float gust, out vec3 flow) {
  float ax = abs(q.x);
  vec2 f = vec2(ax, q.y), e = f - EYE.xy;
  float r = length(e), around = atan(e.y, e.x);
  vec3 eye = vec3(q.x < 0.0 ? -EYE.x : EYE.x, EYE.yz);
  flow = q - eye;
  vec3 crown = q - vec3(0.0, -8.0, 12.0);
  if (q.z < 1.0) r = 99.0;

  // Crown and nape: violet to red, streaked with bare paper.
  float sweep = atan(crown.y, crown.x), reach = length(crown);
  float streak = noise(vec2(sweep * 13.0 + noise(vec2(reach * 0.3, sweep * 5.0)), reach * 0.3));
  vec4 c = mix(vec4(0.42, 0.90, 0.10, 0.06), vec4(0.0, 0.92, 0.62, 0.06), smoothstep(-9.0, 9.0, q.x + noise(q.xy * 0.2) * 8.0 - 4.0));
  c = mix(c, PAPER, smoothstep(0.62, 0.72, streak) * 0.95);

  // The ruff framing the face: flecked with black.
  float peak = smoothstep(0.0, 1.5, (-14.5 - q.y) * 0.62 - ax);
  float ruff = smoothstep(14.8, 13.8, r + (noise(vec2(around * 12.0, 4.0)) - 0.5) * 2.0) * (1.0 - peak);
  c = mix(c, mix(PAPER, BLACK, smoothstep(0.38, 0.55, noise(vec2(around * 8.0, r * 0.5)))), ruff);

  // The face: yellow and orange feathers fanning out from each eye.
  float fan = noise(vec2(around * 7.0, r * 0.16 + 3.0)) * 0.65 + noise(vec2(around * 15.0, r * 0.3)) * 0.35;
  vec4 face = mix(YELLOW, ORANGE, smoothstep(0.38, 0.66, fan));
  face = mix(face, RED, smoothstep(6.6, 4.4, r) * 0.6);
  c = mix(c, face, smoothstep(12.4, 11.4, r) * (1.0 - peak));

  // White brows sweeping up from the beak, and pale whiskers beside it.
  float brow = max(taper(f, vec2(0.6, -12.5), vec2(9.5, -25.0), 1.5, 2.3), taper(f, vec2(1.8, -8.0), vec2(6.0, -3.0), 2.0, 1.6));
  float soft = smoothstep(-0.7, 0.7, brow + gust * 0.3) * step(1.0, q.z);
  c = mix(c, PAPER, soft);
  if (r > 14.3 || soft > 0.5 || peak > 0.5) flow = crown;
  return c;
}

vec4 bodyInk(vec3 p, float gust, out vec3 flow, out float dim) {
  float side = p.x - 50.0 - lean * (88.0 - p.y) * 0.1;
  float azimuth = atan(side, p.z + 2.0);
  vec4 q = feathers(vec2(azimuth * 3.2 + gust * 0.07, (p.y - 42.0) / 6.8 + noise(vec2(azimuth * 3.0, 1.0)) * 0.6));
  float streak = smoothstep(0.72, 0.3, abs(q.x + (q.z - 0.5) * 0.4) + (0.75 - q.y) * 0.5) * smoothstep(0.15, 0.45, q.y);
  streak *= step(0.16, q.z);
  float bib = smoothstep(59.0, 51.0, p.y + abs(side) * 0.2 + (q.z - 0.5) * 6.0);
  vec4 c = mix(PAPER, mix(RED, vec4(0.0, 0.92, 0.55, 0.0), step(0.7, q.z)), max(streak, bib));
  c = mix(c, mix(VIOLET, CYAN, smoothstep(52.0, 66.0, p.y)), smoothstep(0.95, 1.15, abs(azimuth) + (q.z - 0.5) * 0.3));
  dim = q.w * 0.25;
  flow = vec3(side * 0.012 - q.x * 0.4, 1.0, 0.15);
  return c;
}

vec4 eyeInk(vec3 q, out vec3 flow) {
  vec3 m = vec3(abs(q.x), q.yz) - EYE;
  flow = vec3(-m.y, m.x, 0.0);
  float off = acos(clamp(dot(normalize(m), normalize(vec3(0.10, 0.03, 1.0))), -1.0, 1.0));
  vec4 c = mix(vec4(0.0, 0.25, 0.5, 0.78), vec4(0.0, 0.12, 0.85, 0.0), smoothstep(0.34, 0.56, off));
  c = mix(c, vec4(0.0, 0.5, 0.8, 0.12), smoothstep(0.80, 0.98, off));
  // The upper lid comes down to blink.
  if (m.y < mix(-4.0, 4.2, blink)) { c = ORANGE; flow = vec3(1.0, 0.1, 0.0); }
  return c;
}

// --- Wings and tail: flat layers behind the body ---

const int FLIGHT = 0, COVERT = 1, TAIL = 2, LEAF = 3;
vec4 best; // ink
float bestDim;
bool found;
vec2 bestWay;

void feather(vec2 p, vec2 root, float angle, float size, float width, float id, float dim, int kind) {
  vec2 d = vec2(cos(angle), sin(angle)), o = p - root;
  float l = dot(o, d) / size, c = dot(o, vec2(-d.y, d.x));
  if (l < 0.0 || l > 1.0) return;
  float edge = width * mix(0.45, 1.0, smoothstep(0.0, 0.45, l)) * sqrt(1.0 - pow(max(0.0, (l - 0.78) / 0.22), 2.0));
  float x = c / edge;
  if (abs(x) > 1.0 + (noise(vec2(l * 14.0, id * 9.0)) - 0.7) * 0.25) return;
  float bar = smoothstep(-0.1, 0.25, sin(l * size * 0.78 + id * 1.3 + abs(x) * 0.5));
  vec4 ink = mix(vec4(0.62, 0.0, 0.0, 0.0), vec4(0.95, 0.12, 0.0, 0.10), bar);
  if (kind == FLIGHT && abs(abs(x) - 0.55) < 0.3 && bar < 0.1 && l > 0.35) ink = PAPER; // pale spots
  if (kind == COVERT) ink = mix(VIOLET, CYAN, smoothstep(0.55, 0.95, l));
  if (kind == LEAF) ink = GREEN;
  else ink.w += smoothstep(0.2, 0.06, abs(x)) * 0.35 + smoothstep(0.7, 1.0, x) * 0.3;
  best = ink;
  found = true;
  // Feathers curve away from the light, and are shaded where they overlap.
  bestDim = dim + x * 0.1 + 0.3 * (1.0 - smoothstep(0.0, 0.5, l));
  bestWay = d + vec2(-d.y, d.x) * x * 0.45;
}

vec2 turnBy(float angle, float size) { return vec2(cos(angle), sin(angle)) * size; }

void wing(vec2 p, float way) {
  p = vec2((p.x - 50.0 - lean * 3.4) * way, p.y);
  float dim = way < 0.0 ? 0.0 : 0.12;
  float lift = max(arm, 0.0), open = max(hand, 0.0);
  // Shoulder, elbow, wrist and hand. Folded, the bones make a tight Z.
  vec2 shoulder = vec2(mix(10.8, 12.5, lift), 53.0 - lift * 1.5);
  vec2 elbow = shoulder + turnBy(mix(1.30, -0.34, lift), mix(11.5, 12.5, lift));
  vec2 wrist = elbow + turnBy(mix(-1.02, -0.56, lift), mix(13.5, 14.5, lift));
  vec2 tip = wrist + turnBy(mix(1.40, -0.58, open), mix(8.0, 9.0, open));
  float flutter = sin(time * 2.1 + p.x * 0.08) * 0.02 * open;

  // Long feathers: from the hand, then the forearm. Opening fans them apart.
  for (int i = 0; i < 9; i++) {
    float k = 1.0 - float(i) / 8.0;
    float angle = mix(1.70 - k * 0.07, mix(1.18, -0.62, pow(k, 0.85)), open) + flutter * (1.0 + k * 2.0);
    float size = mix(27.0, 24.0, k) * (1.0 - pow(abs(k - 0.6), 2.0) * 0.25) * mix(1.0, 1.06, open);
    feather(p, mix(wrist, tip, k), angle, size, mix(2.5, 3.3, open), float(i) + 1.0, dim + 0.1 * mod(float(i), 2.0), FLIGHT);
  }
  for (int i = 0; i < 8; i++) {
    float k = 1.0 - float(i) / 7.0;
    float angle = mix(1.70, mix(1.78, 1.26, k), lift) + flutter;
    feather(p, mix(elbow, wrist, k), angle, mix(21.0, 25.0, lift), mix(2.7, 3.0, lift), float(i) + 12.0, dim + 0.1 * mod(float(i), 2.0), FLIGHT);
  }
  // Shorter feathers cover the roots, in two rows.
  for (int row = 0; row < 2; row++) {
    float size = row == 0 ? 11.5 : 6.5;
    for (int i = 0; i < 12; i++) {
      float k = 1.0 - float(i) / 11.0;
      vec2 root = k > 0.6 ? mix(wrist, tip, (k - 0.6) / 0.4) : mix(shoulder, wrist, k / 0.6);
      float angle = mix(1.64, k > 0.6 ? mix(1.10, -0.3, (k - 0.6) / 0.4) : mix(1.7, 1.2, k / 0.6), k > 0.6 ? open : lift);
      feather(p, root - vec2(0.0, 1.5), angle, size, 2.5, float(i + row * 12) + 30.0, dim + 0.15, COVERT);
    }
  }
}

void tail(vec2 p) {
  for (int i = 0; i < 5; i++) {
    float k = i == 4 ? 0.0 : (float(i / 2) - 2.0) * (mod(float(i), 2.0) * 2.0 - 1.0) * 0.5;
    feather(p, vec2(50.0 + k * 4.0, 80.0), PI * 0.5 - k * 0.12, 18.5, 2.3, float(i) + 60.0, 0.2, TAIL);
  }
}

void leaves(vec2 p) {
  float stir = sin(time * 1.7 + p.y * 0.1) * 0.07;
  vec2 twig = vec2(95.0, 75.0) + vec2(stir * 6.0, 0.0);
  feather(p, twig, -1.15 + stir, 13.0, 3.0, 80.0, 0.0, LEAF);
  feather(p, twig, -2.35 + stir * 1.4, 12.0, 2.9, 81.0, 0.05, LEAF);
  feather(p, twig + vec2(-1.5, 3.0), 0.12 - stir * 1.6, 12.5, 2.9, 82.0, 0.1, LEAF);
}

// --- The canopy: leaves at three depths, and the twigs they grow on ---

const vec4 FRESH = vec4(0.42, 0.0, 0.95, 0.0), DEEP = vec4(0.88, 0.05, 0.85, 0.16);

// How thickly leaves grow at a point, leaving a clearing for the owl and the text.
float growth(vec2 p, float inner, float outer) {
  float away = length((p - vec2(50.0, 54.0)) / vec2(88.0, 62.0));
  float clumps = smoothstep(0.28, 0.55, fbm(p * 0.032 + 11.0));
  float below = p.y - branchMiddle(p.x);
  float calm = below < 0.0 ? 1.0 : smoothstep(72.0, 100.0, abs(p.x - 50.0)) * (1.0 - smoothstep(12.0, 46.0, below));
  for (int i = 0; i < 10; i++) {
    if (rooms[i].z <= 0.0) continue;
    float gap = length((p - rooms[i].xy) / (rooms[i].zw + 6.0));
    calm *= smoothstep(0.8, 1.1, gap);
  }
  return smoothstep(inner, outer, away) * mix(0.55, 1.0, clumps) * calm;
}

void foliage(vec2 p, float size, float seed, float inner, float outer, float strength, float dim) {
  vec2 middle = floor(p / size);
  float top = -1.0;
  for (int i = 0; i < 9; i++) {
    vec2 c = middle + vec2(i % 3 - 1, i / 3 - 1);
    float a = hash(c + seed), b = hash(c * 1.7 + seed + 5.3), above = hash(c * 2.3 + seed + 9.1);
    if (above < top) continue;
    vec2 at = (c + 0.5 + (vec2(a, b) - 0.5) * 0.9) * size;
    float wanted = growth(at, inner, outer);
    // In front, small sprays also grow along the branch itself.
    if (seed > 50.0) wanted = max(wanted, 0.55 * smoothstep(48.0, 62.0, abs(at.x - 50.0)) * exp(-pow((at.y - branchMiddle(at.x) + 4.0) / 9.0, 2.0)));
    if (hash(c * 3.1 + seed + 2.7) > wanted) continue;
    // Leaves on the same spray point much the same way. Each one nods in the wind.
    float angle = 1.3 + (noise(at * 0.03 + seed) - 0.5) * 4.2 + (b - 0.5) * 1.2;
    angle += sin(time * 1.3 + a * 6.28 + at.x * 0.06) * 0.07 + wind(at) * 0.07;
    vec2 d = vec2(cos(angle), sin(angle)), side = vec2(-d.y, d.x), o = (p - at) / (size * (0.95 + 0.45 * a));
    float l = dot(o, d) + 0.5;
    if (l < 0.0 || l > 1.0) continue;
    float x = dot(o, side) / (0.27 * sin(PI * pow(l, 0.72)) + 0.004);
    if (abs(x) > 1.0) continue;
    top = above;
    found = true;
    float rib = smoothstep(0.2, 0.08, abs(x)) * (1.0 - l * 0.6);
    best = mix(FRESH, DEEP, clamp(b * 0.9 + rib * 0.5 + (x > 0.0 ? 0.15 : -0.1), 0.0, 1.0)) * strength;
    bestDim = dim + (x > 0.0 ? 0.16 : -0.06) + rib * 0.35;
    bestWay = normalize(d + side * sign(x) * 0.7); // veins
  }
}

void twig(vec2 p, vec2 a, vec2 b, float ra, float rb) {
  p.x += sin(time * 0.9 + a.x) * 0.5;
  if (taper(p, a, b, ra, rb) < (noise(p * 0.7) - 0.5) * 0.8) return;
  best = vec4(0.0, 0.10, 0.25, 0.80);
  bestDim = 0.1;
  bestWay = b - a;
  found = true;
}

void twigs(vec2 p) {
  twig(p, vec2(95.0, 75.0), vec2(112.0, 52.0), 1.3, 1.0);
  twig(p, vec2(112.0, 52.0), vec2(134.0, 36.0), 1.0, 0.5);
  twig(p, vec2(112.0, 52.0), vec2(116.0, 26.0), 0.9, 0.4);
  twig(p, vec2(-22.0, 95.0), vec2(-38.0, 66.0), 1.9, 1.3);
  twig(p, vec2(-38.0, 66.0), vec2(-34.0, 34.0), 1.3, 0.7);
  twig(p, vec2(-38.0, 66.0), vec2(-66.0, 44.0), 1.2, 0.6);
  twig(p, vec2(-34.0, 34.0), vec2(-16.0, 12.0), 0.7, 0.4);
  twig(p, vec2(-70.0, -62.0), vec2(-22.0, -24.0), 2.6, 1.7);
  twig(p, vec2(-22.0, -24.0), vec2(14.0, -6.0), 1.7, 0.6);
  twig(p, vec2(176.0, -58.0), vec2(124.0, -20.0), 2.4, 1.5);
  twig(p, vec2(124.0, -20.0), vec2(88.0, -4.0), 1.5, 0.5);
}

// --- Artifacts from the arts and sciences ---
//
// Each is drawn flat, around its own origin: the hook for those that hang, and the
// middle of the base for those that stand on the branch.

const int DNA = 0, VASE = 1, HOURGLASS = 2, MAGNIFIER = 3, BOOKS = 4, SPHERE = 5, CRANE = 6, COMPUTER = 7, VIOLIN = 8, CRAB = 9;
const vec4 WOOD = vec4(0.0, 0.58, 0.85, 0.34), BRASS = vec4(0.0, 0.36, 0.95, 0.10), CASE = vec4(0.0, 0.17, 0.52, 0.12);

void put(vec4 ink, float dim, vec2 way) { best = ink; bestDim = dim; bestWay = way; found = true; }

bool inside(vec2 p, vec2 a, vec2 b, vec2 c) {
  vec3 side = vec3((p.x - b.x) * (a.y - b.y) - (a.x - b.x) * (p.y - b.y),
                   (p.x - c.x) * (b.y - c.y) - (b.x - c.x) * (p.y - c.y),
                   (p.x - a.x) * (c.y - a.y) - (c.x - a.x) * (p.y - a.y));
  return all(lessThan(side, vec3(0.0))) || all(greaterThan(side, vec3(0.0)));
}
bool box(vec2 p, vec2 low, vec2 high) { return all(greaterThan(p, low)) && all(lessThan(p, high)); }

void dna(vec2 q) {
  if (q.y < 0.0 || q.y > 44.0) return;
  float wide = 6.6 * smoothstep(-1.0, 5.0, q.y), turn = q.y * 0.215 - time * 0.6;
  float x1 = wide * cos(turn), z1 = sin(turn), x2 = wide * cos(turn + 2.5), z2 = sin(turn + 2.5);
  bool one = abs(q.x - x1) < 1.45, two = abs(q.x - x2) < 1.45;
  if (one && two) { one = z1 > z2; two = !one; }
  float row = floor(q.y / 4.0);
  if (one) put(vec4(0.45, 0.95, 0.0, 0.12), 0.2 - z1 * 0.3, vec2(-wide * 0.215 * z1, 1.0));
  else if (two) put(vec4(0.95, 0.30, 0.0, 0.08), 0.2 - z2 * 0.3, vec2(-wide * 0.215 * z2, 1.0));
  else if (abs(fract(q.y / 4.0) - 0.5) < 0.23 && q.x > min(x1, x2) && q.x < max(x1, x2)) {
    // Base pairs: two partners each, in four colors.
    float kind = hash(vec2(row, 5.0));
    bool first = ((q.x - (x1 + x2) * 0.5) * (x1 - x2) > 0.0) == (fract(kind * 7.0) < 0.5);
    put(kind < 0.5 ? (first ? RED : GREEN) : (first ? YELLOW : CYAN), 0.0, vec2(1.0, 0.0));
  }
}

const vec4 CLAY = vec4(0.0, 0.60, 0.92, 0.04), GLAZE = vec4(0.0, 0.25, 0.25, 0.92);

bool limb(vec2 p, vec2 a, vec2 b, float ra, float rb) {
  if (taper(p, a, b, ra, rb) <= 0.0) return false;
  put(GLAZE, 0.0, (b - a) * vec2(1.0, -1.0));
  return true;
}

// Prometheus bringing the fire, running right. About 14 units tall, and y points up.
bool prometheus(vec2 p, float phase) {
  vec2 flame = (p - vec2(7.3, 12.5)) / vec2(1.6, 2.0);
  if (length(flame) < 1.0) { put(length(flame + vec2(0.0, 0.3)) < 0.45 ? YELLOW : RED, 0.0, vec2(0.2, 1.0)); return true; }
  vec2 hip = vec2(-0.6, 5.3), neck = vec2(0.7, 8.8);
  if (length(p - vec2(1.2, 10.8)) < 1.5) { put(GLAZE, 0.0, vec2(1.0, 0.0)); return true; }
  if (limb(p, neck, hip, 1.8, 1.4)) return true;
  if (limb(p, neck, vec2(4.6, 8.2), 0.9, 0.8) || limb(p, vec2(4.6, 8.2), vec2(6.9, 10.6), 0.8, 0.6)) return true; // the raised arm
  for (int i = 0; i < 2; i++) {
    float step = phase + float(i) * PI, swing = sin(step), fold = swing - 0.25 - 1.1 * max(0.0, cos(step));
    vec2 knee = hip + 2.7 * vec2(sin(swing), -cos(swing)), foot = knee + 2.6 * vec2(sin(fold), -cos(fold));
    if (limb(p, hip, knee, 1.35, 1.0) || limb(p, knee, foot, 1.0, 0.75)) return true;
  }
  if (inside(p, vec2(0.6, 10.2), vec2(-8.2, 8.2 + sin(phase * 2.0)), vec2(-3.0, 4.6 + 0.4 * sin(phase * 2.0 + 1.0)))) { put(vec4(0.15, 0.95, 0.65, 0.55), 0.0, vec2(1.0, -0.3)); return true; } // his cloak
  return false;
}

void vase(vec2 q) { // a Greek amphora, turning once in about two minutes
  float h = -q.y, ax = abs(q.x);
  if (h < 0.0 || h > 31.0 || ax > 11.0) return;
  float t = clamp((h - 3.0) / 21.0, 0.0, 1.0);
  float edge = h < 2.4 ? 5.0 : h < 3.4 ? 3.2 : h < 24.0 ? 3.0 + 7.0 * sin(PI * pow(t, 1.3)) : h < 28.8 ? 3.0 : 4.9;
  float shade = q.x / 10.0 * 0.28 + 0.08;
  if (ax > edge) { // the handles
    vec2 p = vec2(ax, h);
    if (taper(p, vec2(3.0, 27.6), vec2(6.8, 26.8), 0.7, 0.8) > 0.0) put(GLAZE, 0.0, vec2(1.0, 0.0));
    else if (taper(p, vec2(6.8, 26.8), vec2(7.0, 20.5), 0.8, 0.8) > 0.0) put(GLAZE, 0.0, vec2(0.0, 1.0));
    return;
  }
  float around = asin(clamp(q.x / edge, -1.0, 1.0)) * 10.0 - time * 0.55; // along the surface, 63 units all the way round
  vec2 level = vec2(1.0, q.x * 0.03), upright = vec2(q.x * 0.04, 1.0);
  if (h < 2.4 || h > 28.8) put(GLAZE, shade, level);
  else if (h < 3.4) put(CLAY, 0.4, level);
  else if (h < 6.2) put(abs(fract(around / 3.14) - 0.5) < 0.42 * (1.0 - (h - 3.4) / 3.4) ? GLAZE : CLAY, shade, upright); // rays
  else if (h < 7.8) put(GLAZE, shade, level);
  else if (h < 21.6) {
    vec2 p = vec2(mod(around + 10.47, 20.94) - 10.47, h - 7.9); // three of him, so one is always in view
    float which = floor((around + 10.47) / 20.94); // each a little further into his stride
    if (!prometheus(p / 0.93, time * 1.1 + which * 2.1 + 0.6)) put(CLAY, shade, level);
  } else if (h < 23.3) put(GLAZE, shade, level);
  else put(fract(around / 2.1 + 0.21) < 0.42 ? GLAZE : CLAY, shade, upright); // tongues on the shoulder and neck
}

void hourglass(vec2 q) {
  const float RUN = 21.0, TURN = 1.8;
  q.y += 13.5;
  float clock = mod(time, RUN + TURN), left = max(0.0, 1.0 - clock / RUN);
  float flip = smoothstep(0.0, 1.0, (clock - RUN) / TURN) * PI;
  q = mat2(cos(flip), -sin(flip), sin(flip), cos(flip)) * q;
  float ax = abs(q.x), ay = abs(q.y);
  if (ax > 8.6 || ay > 13.5) return;
  if (ay > 11.2) { put(WOOD, ay > 12.6 ? 0.25 : 0.0, vec2(1.0, 0.0)); return; }
  if (ax > 6.9 && ax < 8.1) { put(WOOD, q.x > 0.0 ? 0.3 : 0.05, vec2(0.0, 1.0)); return; }
  float glass = 0.9 + 5.0 * sqrt(smoothstep(0.0, 8.0, ay));
  if (ax > glass + 0.55) return;
  bool sand = q.y < 0.0 ? -q.y < 10.2 * pow(left, 0.6) - (1.0 - ax / glass) * 1.6 * step(0.02, left)
                        : q.y > 11.2 - 8.6 * pow(1.0 - left, 0.6) + ax * 0.42;
  if (sand && ax < glass - 0.2) put(vec4(0.0, 0.34, 0.95, 0.0), 0.1 + q.x * 0.03, vec2(1.0, q.x * 0.1));
  else if (ax < 0.5 && q.y > -1.0 && left > 0.0) put(ORANGE, 0.0, vec2(0.0, 1.0));
  else if (ax > glass - 0.6) put(vec4(0.75, 0.22, 0.0, 0.12), 0.0, vec2(-q.x * 0.25, ay > 3.0 ? 2.0 : 1.0));
  else put(PAPER, -0.3, vec2(0.0, 1.0));
}

void magnifier(vec2 q, float lean) { // the second pass enlarges what the lens is over
  vec2 o = q - vec2(0.0, 31.0);
  float r = length(o);
  if (r > 9.6 && r < 11.9) put(r > 10.9 ? vec4(0.0, 0.2, 0.3, 0.92) : BRASS, dot(o, vec2(0.02, 0.02)), vec2(-o.y, o.x));
  else if (box(q, vec2(-1.2, 16.4), vec2(1.2, 20.0))) put(BRASS, 0.1, vec2(1.0, 0.0));
  else if (q.y > 0.0 && q.y < 16.5 && abs(q.x) < 1.5 + 0.5 * sin(q.y * 0.19)) put(vec4(0.0, 0.85, 0.80, 0.30), q.x * 0.14, vec2(0.0, 1.0));
  else if (r < 9.7) {
    // A leaf growing behind it, which stays put while the glass swings.
    float angle = 0.85 + sin(time * 1.1) * 0.06;
    vec2 d = vec2(cos(angle), sin(angle)), side = vec2(-d.y, d.x);
    vec2 w = mat2(cos(lean), sin(lean), -sin(lean), cos(lean)) * q - vec2(0.0, 31.0);
    float l = dot(w, d) / 9.4 + 0.5, x = dot(w, side) / (2.9 * sin(PI * pow(clamp(l, 0.0, 1.0), 0.72)) + 0.02);
    if (l > 0.0 && l < 1.0 && abs(x) < 1.0) {
      float rib = smoothstep(0.22, 0.10, abs(x)), vein = step(0.62, fract(l * 4.5 - abs(x) * 0.8));
      put(mix(FRESH, DEEP, max(rib, vein * 0.8)), 0.1 + rib * 0.4 + (x > 0.0 ? 0.12 : 0.0), rib > 0.5 ? d : normalize(d + side * sign(x) * 0.7));
    } else put(PAPER, -0.35, vec2(0.0, 1.0)); // glass
  }
}

void books(vec2 q) {
  // Three closed books, spines toward us.
  for (int i = 0; i < 3; i++) {
    float f = float(i), low = -f * 4.1;
    vec2 ends = i == 0 ? vec2(-12.6, 12.0) : i == 1 ? vec2(-10.8, 12.4) : vec2(-11.6, 9.8);
    if (q.y < low && q.y > low - 4.1 && q.x > ends.x && q.x < ends.y) {
      vec4 cover = i == 0 ? RED : i == 1 ? vec4(0.95, 0.35, 0.0, 0.12) : vec4(0.85, 0.0, 0.85, 0.15);
      float band = min(abs(q.x - ends.x - 3.0), abs(q.x - ends.y + 3.0));
      put(band < 0.7 ? YELLOW : cover, (q.y - low + 4.1) * 0.09, band < 0.7 ? vec2(0.0, 1.0) : vec2(1.0, 0.0));
      return;
    }
  }
  // An open one on top, and a page turning over.
  float ax = abs(q.x), t = ax / 11.6;
  if (t > 1.0) return;
  float rise = -13.2 - 3.6 * sin(PI * pow(t, 0.62)), slope = -(0.7 - t) * sign(q.x) * 0.7;
  float turn = smoothstep(0.1, 0.75, fract(time / 5.5)) * 2.5 + 0.32, reach = length(q - vec2(0.0, -14.0));
  float bend = turn - 0.5 * sin(turn) * reach / 10.0;
  vec2 page = vec2(cos(bend), -sin(bend)), o = q - vec2(0.0, -14.0);
  if (reach < 10.0 && dot(o, page) > 0.0 && abs(dot(o, vec2(-page.y, page.x))) < 0.55) put(vec4(0.8, 0.3, 0.0, 0.2), 0.1, page);
  else if (q.y > rise && q.y < rise + 2.9 && q.y < -12.2) {
    if (ax < 0.5) put(BLACK, 0.0, vec2(0.0, 1.0));
    else put(q.y < rise + 0.9 ? vec4(0.0, 0.1, 0.3, 0.75) : PAPER, 0.3, vec2(1.0, slope));
  } else if (q.y >= rise + 2.9 && q.y < -12.2) put(vec4(0.6, 0.8, 0.0, 0.15), 0.1, vec2(1.0, slope));
}

void sphere(vec2 q) { // an armillary sphere: rings around a small earth
  const float R = 13.0;
  vec2 o = q - vec2(0.0, 18.0);
  float r = length(o);
  if (box(q, vec2(-1.0, 0.0), vec2(1.0, 4.4))) { put(BRASS, 0.2, vec2(0.0, 1.0)); return; }
  if (r > R + 1.5) return;
  if (r > R - 0.3) { put(BRASS, o.x * 0.03 + 0.1, vec2(-o.y, o.x)); return; }
  float z = sqrt(R * R - r * r), spin = time * 0.35;
  vec3 pole = normalize(vec3(0.36, -0.82, 0.44));
  vec3 u = normalize(cross(pole, vec3(0.0, 0.0, 1.0))), v = cross(pole, u);
  vec3 around = u * cos(spin) + v * sin(spin), slant = normalize(pole * 0.84 + (u * cos(spin * 0.7) - v * sin(spin * 0.7)) * 0.54);
  for (int face = 0; face < 2; face++) { // the near side, then the far side
    vec3 p = vec3(o, face == 0 ? z : -z);
    float dim = face == 0 ? 0.0 : 0.45;
    vec3 ring = abs(dot(p, pole)) < 1.15 ? pole : abs(dot(p, slant)) < 1.25 ? slant : abs(dot(p, around)) < 0.95 ? around : vec3(0.0);
    if (ring != vec3(0.0)) {
      vec4 ink = ring == pole ? BRASS : ring == slant ? vec4(0.0, 0.85, 0.75, 0.05) : vec4(0.92, 0.35, 0.0, 0.12);
      put(ink * (face == 0 ? 1.0 : 0.62), dim * 0.3, cross(ring, p).xy);
      return;
    }
    if (face == 0 && r < 3.5) { put(noise(o * 0.7 + vec2(time * 0.5, 0.0)) > 0.5 ? GREEN : CYAN, o.x * 0.1, vec2(-o.y, o.x)); return; }
    if (face == 0 && length(cross(vec3(o, 0.0), normalize(vec3(pole.xy, 0.0)))) < 0.5) { put(BLACK * 0.7, 0.0, pole.xy); return; }
  }
}

void crane(vec2 q) { // folded paper, turning a little on its thread
  float flap = sin(time * 1.3);
  q.x /= cos(sin(time * 0.45) * 0.6);
  vec2 near = vec2(-6.5, -1.5 + flap * 1.6), far = vec2(8.0, 0.5 - flap * 1.2);
  if (inside(q, vec2(-5.0, 13.5), vec2(4.5, 14.0), near)) put(q.x > mix(near.x, 0.6, (q.y - near.y) / 15.0) ? RED : ORANGE, 0.0, near - vec2(0.0, 14.0));
  else if (inside(q, vec2(-5.6, 13.4), vec2(5.6, 13.4), vec2(0.0, 20.0))) put(RED, q.x > 0.0 ? 0.4 : 0.2, vec2(1.0, 0.7 * sign(-q.x)));
  else if (taper(q, vec2(-3.0, 15.0), vec2(-12.5, 5.0), 2.1, 0.8) > 0.0) put(ORANGE, 0.1, vec2(1.0, 1.0));
  else if (taper(q, vec2(-12.5, 5.0), vec2(-17.0, 8.0), 1.1, 0.4) > 0.0) put(RED, 0.2, vec2(1.0, -0.7));
  else if (inside(q, vec2(-3.0, 13.8), vec2(5.5, 13.8), far)) put(YELLOW, 0.2, far - vec2(1.5, 13.0));
  else if (taper(q, vec2(3.0, 15.0), vec2(15.0, 4.0), 2.1, 0.5) > 0.0) put(ORANGE, 0.25, vec2(1.0, -0.9));
}

void computer(vec2 q) {
  if (box(q, vec2(-12.6, -6.6), vec2(12.6, 0.0))) {
    bool slot = box(q, vec2(2.0, -4.2), vec2(10.0, -2.8)), lamp = box(q, vec2(-10.0, -4.4), vec2(-8.4, -2.6));
    bool edge = q.y < -5.6 || abs(q.x) > 11.7;
    put(slot ? BLACK : lamp ? RED : CASE, edge ? 0.45 : 0.1, vec2(1.0, 0.0));
  } else if (box(q, vec2(-5.0, -8.2), vec2(5.0, -6.6))) put(CASE, 0.7, vec2(1.0, 0.0));
  else if (box(q, vec2(-10.8, -26.0), vec2(10.8, -8.2))) {
    vec2 s = q - vec2(-8.0, -23.6);
    if (s.x < 0.0 || s.x > 16.0 || s.y < 0.0 || s.y > 12.4) {
      bool rim = s.x > -0.9 && s.x < 16.9 && s.y > -1.2 && s.y < 13.4;
      put(CASE, rim ? 0.6 : abs(q.x) > 9.9 || q.y < -25.0 ? 0.4 : 0.1, abs(q.x) > 8.4 ? vec2(0.0, 1.0) : vec2(1.0, 0.0));
      return;
    }
    // Lines of code, with the cursor blinking after the last one.
    float line = floor(s.y / 2.5), indent = line < 0.5 ? 1.0 : line > 3.5 ? 1.0 : 2.8;
    float end = line > 3.5 ? 3.2 : 8.0 + hash(vec2(line, 2.0)) * 7.0, word = floor((s.x + line * 1.7) / 3.4);
    bool row = fract(s.y / 2.5) > 0.5, lit = row && s.x > indent && s.x < end && fract((s.x + line * 1.7) / 3.4) > 0.24;
    bool cursor = line > 3.5 && s.x > 4.2 && s.x < 6.2 && fract(time * 0.8) < 0.55;
    float kind = hash(vec2(word, line + 4.0));
    if (cursor || lit) put(cursor || kind < 0.6 ? vec4(0.55, 0.0, 0.95, 0.0) : kind < 0.8 ? YELLOW : CYAN, 0.0, vec2(1.0, 0.0));
    else put(vec4(0.6, 0.2, 0.5, 0.88), 0.0, vec2(0.0, 1.0));
  }
}

void violin(vec2 q) {
  float ax = abs(q.x), shiver = sin(time * 34.0 + q.y * 1.4) * 0.35 * smoothstep(0.35, 0.8, sin(time * 0.7));
  if (length(q - vec2(0.3, 2.2)) < 2.3) { put(WOOD, 0.3, vec2(-q.y + 2.2, q.x)); return; }
  if (q.y > 4.0 && q.y < 8.6 && ax < 3.3 && abs(fract(q.y / 2.3) - 0.5) < 0.24) { put(BLACK, 0.0, vec2(1.0, 0.0)); return; }
  if (q.y > 3.6 && q.y < 28.0 && ax < 1.25) { put(q.y < 8.6 ? WOOD : vec4(0.0, 0.2, 0.2, 0.92), abs(q.x + shiver) < 0.5 ? -0.3 : 0.1, vec2(shiver * 0.3, 1.0)); return; }
  float upper = 6.1 * sqrt(max(0.0, 1.0 - pow((q.y - 23.6) / 5.8, 2.0)));
  float lower = 8.2 * sqrt(max(0.0, 1.0 - pow((q.y - 36.2) / 7.6, 2.0)));
  float edge = max(max(upper, lower), q.y > 23.0 && q.y < 36.0 ? 4.5 : 0.0);
  if (ax > edge || edge < 0.1) return;
  float hole = abs(ax - 3.3 - 0.55 * sin((q.y - 30.5) * 0.8));
  if (hole < 0.5 && q.y > 27.6 && q.y < 33.4) put(BLACK, 0.2, vec2(0.0, 1.0));
  else if (ax < 1.35 && q.y > 35.0 && q.y < 42.0) put(BLACK, 0.0, vec2(0.0, 1.0));
  else if (ax < 2.4 && abs(q.y - 32.6) < 0.8) put(YELLOW, 0.0, vec2(1.0, 0.0));
  else if (ax < 1.0 && q.y < 35.0) put(BLACK * 0.75, abs(q.x + shiver) < 0.5 ? -0.3 : 0.1, vec2(shiver * 0.3, 1.0));
  else put(vec4(0.0, 0.62, 0.95, 0.06), edge - ax < 1.1 ? 0.55 : q.x * 0.04 + 0.05, vec2(q.x * 0.06, 1.0));
}

void crab(vec2 q, float stride) {
  float ax = abs(q.x), way = sign(q.x);
  if (length((q - vec2(0.0, -4.4)) / vec2(5.0, 2.9)) < 1.0) { put(RED, (q.y + 5.4) * 0.12, vec2(1.0, q.x * (q.y + 4.4) * 0.05)); return; }
  if (ax > 1.1 && ax < 2.3 && q.y < -6.6 && q.y > -9.4) { put(q.y < -8.0 ? BLACK : RED, 0.0, vec2(0.0, 1.0)); return; }
  vec2 claw = vec2(ax, q.y) - vec2(7.2, -7.2 + sin(time * 2.2 + way) * 0.5);
  if (length(claw) < 2.1 && !(claw.y < 0.0 && abs(claw.x - 0.2) < 0.5)) { put(ORANGE, 0.1, vec2(way * 0.4, 1.0)); return; }
  if (taper(vec2(ax, q.y), vec2(4.2, -5.0), vec2(6.8, -6.2), 0.8, 0.7) > 0.0) { put(RED, 0.2, vec2(way, -0.4)); return; }
  for (int i = 0; i < 3; i++) {
    float f = float(i), lift = max(0.0, sin(stride * 1.7 + f * 2.1 + way)) * 1.1;
    if (taper(vec2(ax, q.y), vec2(3.0 + f * 0.6, -3.6), vec2(4.2 + f * 1.9, -0.2 - lift), 0.7, 0.45) > 0.0) { put(RED, 0.3, vec2(way * (0.5 + f * 0.4), 1.0)); return; }
  }
}

// Wings pass in front of the things that hang, and behind the ones on the branch.
void artifacts(vec2 p, bool front) {
  for (int i = 0; i < 10 && !found; i++) {
    vec4 prop = props[i]; // position, size and lean
    if (prop.z <= 0.0) continue;
    bool hangs = i == DNA || i == MAGNIFIER || i == SPHERE || i == CRANE || i == VIOLIN;
    if (front != ((!hangs || i == MAGNIFIER) && !(i == CRAB && canopy < 0.5))) continue;
    vec2 q = p - prop.xy;
    q = mat2(cos(prop.w), -sin(prop.w), sin(prop.w), cos(prop.w)) * q / prop.z;
    if (abs(q.x) > 18.0 || q.y > 47.0 || (!hangs && q.y < -30.0)) continue;
    if (i == DNA) dna(q);
    else if (i == VASE) vase(q);
    else if (i == HOURGLASS) hourglass(q);
    else if (i == MAGNIFIER) magnifier(q, prop.w);
    else if (i == BOOKS) books(q);
    else if (i == SPHERE) sphere(q);
    else if (i == CRANE) crane(q);
    else if (i == COMPUTER) computer(q);
    else if (i == VIOLIN) violin(q);
    else crab(q, prop.x);
    if (!found && hangs && q.y < (i == CRANE ? 13.0 : 0.6) && abs(q.x) < 0.55) put(vec4(0.0, 0.1, 0.3, 0.72), 0.0, vec2(0.0, 1.0)); // the cord
  }
}

vec3 printed(vec4 ink) {
  return mix(vec3(1.0), vec3(0.086, 0.635, 0.863), ink.x) * mix(vec3(1.0), vec3(0.902, 0.247, 0.565), ink.y)
       * mix(vec3(1.0), vec3(1.0, 0.824, 0.10), ink.z) * mix(vec3(1.0), vec3(0.114, 0.106, 0.094), ink.w);
}

// --- Putting it together ---

void main() {
  vec2 at = frame.xy + gl_FragCoord.xy * frame.zw;
  float cy = cos(turned.x), sy = sin(turned.x), cp = cos(turned.y), sp = sin(turned.y), cr = cos(turned.z), sr = sin(turned.z);
  mat3 yaw = mat3(cy, 0.0, -sy, 0.0, 1.0, 0.0, sy, 0.0, cy);
  mat3 pitch = mat3(1.0, 0.0, 0.0, 0.0, cp, -sp, 0.0, sp, cp);
  mat3 roll = mat3(cr, sr, 0.0, -sr, cr, 0.0, 0.0, 0.0, 1.0);
  mat3 fromHead = roll * yaw * pitch;
  toHead = transpose(fromHead);

  float gust = wind(at);
  vec3 p = vec3(at, 34.0);
  float d = 0.0, nearest = 99.0;
  vec3 close = p;
  bool hit = false;
  // Only march where the owl or the branch can be.
  bool near = abs(at.x - 50.0) < 38.0 || abs(at.y - branchMiddle(at.x)) < 12.0 || abs(at.x - 91.0) < 9.0;
  for (int i = 0; near && i < 56; i++) {
    d = scene(p);
    if (d < nearest) { nearest = d; close = p; }
    if (d < 0.08) { hit = true; break; }
    p.z -= d * 0.82;
    if (p.z < -24.0) break;
  }
  // Loose feathers stray past the outline.
  bool stray = !hit && nearest < 1.5 * noise(at * vec2(1.3, 0.9) + gust * 0.3) && close.y < 84.0;
  if (stray) p = close;

  vec4 ink = PAPER;
  vec2 way = vec2(0.0, 1.0);
  float shade = 0.0, present = 0.0, spot = 0.0, loose = 1.0;
  found = false;
  if (canopy > 0.5) foliage(at, 18.0, 61.0, 1.12, 1.45, 1.0, 0.14);
  bool leaf = found;
  if (!found) artifacts(at, true);
  if (found) { // in front of everything
    ink = best;
    shade = bestDim;
    way = bestWay;
    present = 1.0;
    loose = leaf ? 1.0 : 0.0;
  } else if (hit || stray) {
    int part = partAt(p);
    vec3 n = normalAt(p), flow = vec3(0.0, 1.0, 0.0), q = headPoint(p);
    if (part == HEAD) { ink = headInk(q, gust, flow); flow = fromHead * flow; }
    else if (part == EYES) { ink = eyeInk(q, flow); flow = fromHead * flow; spot = 1.0 - blink; }
    else if (part == BEAK) { ink = BLACK * mix(1.0, 0.6, smoothstep(0.5, -0.9, q.x)); flow = fromHead * vec3(0.0, 1.0, 0.0); }
    else if (part == BODY) ink = bodyInk(p, gust, flow, shade);
    else if (part == TOES) { ink = vec4(0.0, 0.24, 1.0, 0.0); flow = vec3(1.0, 0.15, 0.0); }
    else if (part == CLAWS) ink = BLACK;
    else {
      float around = atan(p.y - branchMiddle(p.x), p.z);
      float grain = fbm(vec2(p.x * 0.2, around * 3.2));
      ink = vec4(0.0, 0.0, 0.0, mix(0.95, 0.5, smoothstep(0.35, 0.7, grain)));
      ink = mix(ink, GREEN, smoothstep(0.56, 0.62, fbm(p.xy * 0.15 + 20.0)) * step(around, 0.2));
      flow = vec3(1.0, -0.09 + (grain - 0.5) * 1.8, 0.0);
    }
    if (part != HEAD && part != BODY) loose = 0.0;
    float light = max(0.0, dot(n, LIGHT) * 0.85 + 0.15) * mix(0.4, 1.0, shadowAt(p + n * 0.6));
    shade += (1.0 - light) * 0.5 + (1.0 - crevice(p, n)) * 0.35;
    flow -= n * dot(flow, n);
    way = flow.xy;
    present = hit ? 1.0 : 0.55;
  } else {
    if (canopy > 0.5) {
      foliage(at, 9.0, 7.0, 0.42, 0.82, 0.32, -0.1);
      twigs(at);
      foliage(at, 13.0, 23.0, 0.8, 1.08, 0.9, 0.0);
    }
    bool leafy = found;
    found = false;
    artifacts(at, false);
    bool thing = found, behind = leafy || thing;
    found = false;
    tail(at);
    wing(at, -1.0);
    wing(at, 1.0);
    if (found) bestDim += 0.3 * (1.0 - smoothstep(15.0, 26.0, abs(at.x - 50.0)));
    leaves(at);
    if (thing && !found) loose = 0.0;
    if (found || behind) {
      ink = best;
      shade = bestDim;
      way = bestWay;
      present = 1.0;
    }
  }
  // Wind runs through the feathers in waves: marks turn as one passes, and
  // catch the light at its crest.
  float phase = dot(at, vec2(0.15, 0.11)) - time * 1.9 + noise(at * 0.055 + vec2(0.0, time * 0.06)) * 8.0;
  float sway = sin(phase) * (0.38 + fluff * 0.3) + gust * 0.25 + (noise(at * 0.2 + vec2(-time * 0.5, 0.0)) - 0.5) * 0.5;
  sway *= loose;
  way = mat2(cos(sway), sin(sway), -sin(sway), cos(sway)) * way;
  float glint = pow(0.5 + 0.5 * cos(phase), 3.0) * loose;

  // Shade prints heavier and darker, with a trace of blue on bare paper.
  float most = max(max(ink.x, ink.y), max(ink.z, ink.w));
  shade -= glint * 0.22;
  float weight = most * (0.70 + shade * 0.55) + (1.0 - most) * (0.12 + shade * 0.28);
  vec4 pure = most > 0.12 ? ink / most : vec4(0.75, 0.15, 0.0, 0.12);
  pure.w += smoothstep(0.35, 0.95, shade) * 0.5 * step(0.12, most);
  // On load the marks spread outward from the face.
  present *= smoothstep(0.0, 0.5, grown - length(at - vec2(50.0, 36.0)) / 60.0 - noise(at * 0.3) * 0.4);
  outColor = vec4(printed(clamp(pure, 0.0, 1.0)), clamp(weight, 0.0, 1.0) * present);
  outWay = vec4(fract(atan(way.y, way.x) / PI + 1.0), spot, 0.0, 1.0);
}`;

const CHARACTER_LOOK = `#version 300 es
precision highp float;
uniform sampler2D colorMap, wayMap, glyphs, bigGlyphs;
uniform vec2 cell;
uniform vec3 lens; // middle and radius, in pixels
out vec4 outColor;
const vec3 PAPER = vec3(0.9686, 0.9569, 0.9176);
void main() {
  // Each pixel belongs to exactly one cell, and each cell holds one character.
  ivec2 pixel = ivec2(gl_FragCoord.xy), size = ivec2(cell), at = pixel / size;
  ivec2 inside = pixel - at * size;
  bool magnified = distance((vec2(at) + 0.5) * cell, lens.xy) < lens.z;
  if (magnified) { // the scene at twice the size, in characters twice as big
    ivec2 big = pixel / (size * 2);
    inside = pixel - big * size * 2;
    at = ivec2((lens.xy + (vec2(big) + 0.5) * cell * 2.0) * 0.5 / cell);
    size *= 2;
  }
  vec4 ink = texelFetch(colorMap, at, 0);
  vec2 way = texelFetch(wayMap, at, 0).rg; // direction, and 1 for an eye
  if (ink.a < 0.03) { outColor = vec4(PAPER, 1.0); return; }

  // The sheet has a column for each direction and a row for each weight.
  int lean = int(way.r * float(LEANS) + 0.5) % LEANS;
  int weight = ink.a < 0.36 ? 0 : ink.a < 0.70 ? 1 : ink.a < 0.93 ? 2 : 3;
  if (way.g > 0.5) { lean = min(int(ink.a * 4.0), 3); weight = 4; }
  ivec2 place = ivec2(lean, weight) * size + ivec2(inside.x, size.y - 1 - inside.y);
  float mark = magnified ? texelFetch(bigGlyphs, place, 0).a : texelFetch(glyphs, place, 0).a;
  // A faint wash of the same ink behind the character holds each patch together.
  float bright = max(ink.r, max(ink.g, ink.b));
  float wash = weight == 0 ? 0.0 : ink.a * mix(0.05, 0.2, smoothstep(0.15, 0.5, bright)); // gray would look muddy
  vec3 deep = pow(ink.rgb, vec3(1.25));
  outColor = vec4(PAPER * mix(mix(vec3(1.0), ink.rgb, wash), deep, mark), 1.0);
}`;

// Characters by direction: flat, then turning counterclockwise by 15 degrees a step.
const CHARACTERS = [
  "..,,'':'``..", // pale feathers stay almost bare
  "-~///)|(\\\\\\~",
  "=~///)|(\\\\\\~",
  "=%777JI[NNN%", // shadow
];
// How bold each row is, then the eyes: the font's weight, and extra ink around it.
const BOLD = [[500, 0], [700, 0.05], [800, 0.09], [800, 0.1], [700, 0.03]];
const EYES = ".o0@";

const STROKE_LOOK = `#version 300 es
precision highp float;
uniform sampler2D colorMap, wayMap;
uniform vec2 cell;
uniform vec3 lens; // middle and radius, in pixels
out vec4 outColor;
const float PI = 3.14159265;
const vec3 PAPER = vec3(0.9686, 0.9569, 0.9176);
void main() {
  // Each pixel belongs to exactly one cell.
  ivec2 at = ivec2(gl_FragCoord.xy / cell);
  vec2 size = cell, p = gl_FragCoord.xy - (vec2(at) + 0.5) * cell;
  if (distance((vec2(at) + 0.5) * cell, lens.xy) < lens.z) { // the scene at twice the size, in strokes twice as big
    size = cell * 2.0;
    vec2 middle = (floor(gl_FragCoord.xy / size) + 0.5) * size;
    p = gl_FragCoord.xy - middle;
    at = ivec2((lens.xy + middle) * 0.5 / cell);
  }
  vec4 ink = texelFetch(colorMap, at, 0);
  vec2 way = texelFetch(wayMap, at, 0).rg; // direction, and 1 for a round dot

  // The stroke fits a box of 4 x 6 in a cell of 5 x 7, whichever way it points.
  vec2 room = size * vec2(4.0 / 5.0, 6.0 / 7.0) * 0.5;
  vec2 along = way.g > 0.5 ? vec2(0.0, 1.0) : vec2(cos(way.r * PI), -sin(way.r * PI));
  float thick = room.x * (way.g > 0.5 ? mix(0.5, 1.0, ink.a) : mix(0.18, 0.74, ink.a));
  vec2 reach = (room - thick) / max(abs(along), 1e-3);
  float halfLength = min(reach.x, reach.y);
  float off = length(p - along * clamp(dot(p, along), -halfLength, halfLength)) - thick;
  float stroke = clamp(0.5 - off, 0.0, 1.0);

  // A wash of the same ink fills the cell behind it, fainter under black and white.
  float bright = max(ink.r, max(ink.g, ink.b));
  float wash = ink.a * smoothstep(0.2, 0.5, ink.a) * mix(0.12, 0.34, smoothstep(0.15, 0.5, bright));
  vec3 deep = pow(ink.rgb, vec3(1.2));
  vec3 color = mix(mix(vec3(1.0), ink.rgb, wash), deep, stroke * smoothstep(0.0, 0.06, ink.a));
  outColor = vec4(PAPER * color, 1.0);
}`;

// --- Setting up -------------------------------------------------------------

const button = document.querySelector(".owl");
const canvas = button.querySelector("canvas");

// The owl's look and scene come from site.toml. ?owl=, ?scene= and
// ?artifacts=dna,books override them.
const CHOICES = { owl: ["characters", "strokes"], scene: ["branch", "canopy"] };
const chosen = {};
const query = new URLSearchParams(location.search);
for (const [name, options] of Object.entries(CHOICES)) {
  const asked = query.get(name);
  chosen[name] = options.includes(asked) ? asked : button.dataset[name];
}
chosen.artifacts = (query.get("artifacts") ?? button.dataset.artifacts ?? "").split(/[ ,]+/).filter(Boolean);

const gl = canvas.getContext("webgl2", { antialias: false });

/** Swap in a picture when the owl can't be drawn live. */
function showStill() {
  const still = new Image();
  still.src = `/owl-${chosen.owl}.jpg`;
  still.alt = "A small owl on a branch, tilting its head";
  button.replaceWith(still);
}
if (!gl) {
  showStill();
  throw new Error("WebGL 2 is not available, so the owl is shown as a still picture.");
}
canvas.addEventListener("webglcontextlost", showStill);


function program(fragment) {
  const built = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(built, shader);
  }
  gl.linkProgram(built);
  const places = {};
  return { use: () => gl.useProgram(built), at: (name) => (places[name] ??= gl.getUniformLocation(built, name)) };
}

function texture() {
  const made = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, made);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  return made;
}

const owl = program(OWL);

// `columns` is the fewest and most cells across; `width` is the size to aim for.
const LOOKS = {
  characters: { shader: CHARACTER_LOOK.replace(/LEANS/g, CHARACTERS[0].length), columns: [104, 171], width: 4.9, height: 1.6 },
  strokes: { shader: STROKE_LOOK, columns: [130, 210], width: 4, height: 1.4 },
};
let look;

function apply() {
  look = LOOKS[chosen.owl];
  look.program ??= program(look.shader);
  document.body.classList.toggle("canopy", chosen.scene === "canopy");
  resize();
}

const maps = [texture(), texture()];
const glyphs = texture();
const bigGlyphs = texture();
const buffer = gl.createFramebuffer();
let cell = [5, 7]; // in pixels
let grid = [1, 1];
let framing = [0, 0, 1, 1]; // see the shader
let view = { left: -24, right: 124, top: 5 }; // the edges of the page, in scene units
let farthest = 100; // from the owl's face to the farthest corner

/** Draw a sheet of characters, each one fitted inside a cell of its own. */
function typeset(target, wide, tall) {
  const sheet = new OffscreenCanvas(wide * CHARACTERS[0].length, tall * (CHARACTERS.length + 1));
  const pen = sheet.getContext("2d");
  [...CHARACTERS, EYES].forEach((row, j) => {
    const font = (size) => `${BOLD[j][0]} ${size}px ui-monospace, "SF Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace`;
    // The bar is the tallest character. Leave a little air around it.
    pen.font = font(100);
    const bar = pen.measureText("|");
    const height = bar.actualBoundingBoxAscent + bar.actualBoundingBoxDescent;
    const size = 100 * Math.min((wide * 1.06) / bar.width, (tall * 0.84) / height);
    pen.font = font(size);
    pen.textAlign = "center";
    pen.lineJoin = "round";
    pen.lineWidth = Math.max(0.01, size * BOLD[j][1]);
    const middle = ((bar.actualBoundingBoxAscent - bar.actualBoundingBoxDescent) / 2) * (size / 100);
    [...row].forEach((character, i) => {
      pen.save();
      pen.beginPath();
      pen.rect(i * wide, j * tall, wide, tall);
      pen.clip();
      pen.fillText(character, (i + 0.5) * wide, (j + 0.5) * tall + middle);
      if (BOLD[j][1]) pen.strokeText(character, (i + 0.5) * wide, (j + 0.5) * tall + middle);
      pen.restore();
    });
  });
  gl.bindTexture(gl.TEXTURE_2D, target);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sheet);
}

function resize() {
  const ratio = Math.min(devicePixelRatio, 3);
  canvas.width = Math.round(canvas.clientWidth * ratio);
  canvas.height = Math.round(canvas.clientHeight * ratio);
  // Cells are a whole number of pixels, so every one is identical and sharp.
  const [fewest, most] = look.columns;
  const across = Math.max(fewest, Math.min(most, button.clientWidth / look.width));
  const wide = Math.max(5, Math.round((button.clientWidth * ratio) / across));
  cell = [wide, Math.round(wide * look.height)];
  if (look === LOOKS.characters) {
    typeset(glyphs, ...cell);
    typeset(bigGlyphs, cell[0] * 2, cell[1] * 2); // for the magnifying glass
  }
  grid = [Math.ceil(canvas.width / cell[0]), Math.ceil(canvas.height / cell[1])];
  // The button is the stage. The canvas matches it, or covers the page in the canopy.
  const stage = button.getBoundingClientRect(), all = canvas.getBoundingClientRect();
  const x = 148 / (stage.width * ratio), y = 100 / (stage.height * ratio); // units per pixel
  const left = -24 - (stage.left - all.left) * ratio * x, top = 5 - (stage.top - all.top) * ratio * y;
  const right = left + canvas.width * x, bottom = top + canvas.height * y;
  framing = [left, bottom, cell[0] * x, -cell[1] * y];
  view = { left, right, top };
  arrange();
  farthest = Math.hypot(Math.max(50 - left, right - 50), Math.max(36 - top, bottom - 36));
  gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
  maps.forEach((map, i) => {
    gl.bindTexture(gl.TEXTURE_2D, map);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, ...grid, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, map, 0);
  });
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
}

// --- Artifacts --------------------------------------------------------------
//
// `artifacts` in content/site.toml lists the ones to show. Each is placed where there
// is room: some hang among the leaves, the others stand on the branch. The order here
// is the order of priority, and matches the shader.

const ARTIFACTS = {
  dna: { label: "DNA strand", hangs: true, wide: 15, tall: 44 },
  vase: { label: "Greek vase", wide: 20, tall: 31 },
  hourglass: { label: "Hourglass", wide: 17, tall: 27 },
  magnifier: { label: "Magnifying glass", hangs: true, wide: 24, tall: 43 },
  books: { label: "Books", wide: 26, tall: 23 },
  sphere: { label: "Armillary sphere", hangs: true, wide: 29, tall: 32 },
  crane: { label: "Paper crane", hangs: true, wide: 33, tall: 20 },
  computer: { label: "Old computer", wide: 26, tall: 26 },
  violin: { label: "Violin", hangs: true, wide: 17, tall: 44 },
  crab: { label: "Crab", wide: 19, tall: 10 },
};
const NAMES = Object.keys(ARTIFACTS);
const props = new Float32Array(NAMES.length * 4);
const rooms = new Float32Array(NAMES.length * 4);
let placed = {}; // name: { x, y, size }

// The top of the branch, as in the shader.
const branchMiddle = (x) => 91 - (x - 50) * 0.085 + Math.sin(x * 0.09) * 1.2;
const branchTop = (x) => branchMiddle(x) - Math.max(2.2, Math.min(6.4, 4.7 - ((x + 15) / 130) * 1.2)) + 0.6;

function arrange() {
  placed = {};
  const wanted = NAMES.filter((name) => chosen.artifacts.includes(name) && name !== "crab");
  const hanging = wanted.filter((name) => ARTIFACTS[name].hangs);
  const standing = wanted.filter((name) => !ARTIFACTS[name].hangs);
  const stand = (name, x) => (placed[name] = { x, y: branchTop(x), size: 1 });
  const crab = chosen.artifacts.includes("crab");

  if (chosen.scene === "branch") { // two spots, beside the owl
    const spots = [3, 82];
    for (const name of standing) {
      const x = ARTIFACTS[name].wide > 20 ? 3 : spots.at(-1);
      if (!spots.includes(x)) continue;
      spots.splice(spots.indexOf(x), 1);
      stand(name, x);
    }
    if (crab && spots.length) stand("crab", spots.at(-1));
    return;
  }
  if (crab) stand("crab", 79);

  const roomy = view.right - view.left > 200;
  if (!roomy) { // phones and narrow windows: two hang, and one or two stand
    const phone = button.clientWidth < 500;
    const size = view.top < -50 ? 1.3 : 1;
    const hooks = [view.left + 22 * size, view.right - 22 * size];
    hanging.slice(0, 2).forEach((name, i) => (placed[name] = { x: hooks[i], y: view.top + 7, size }));
    standing.slice(0, phone ? 1 : 2).forEach((name, i) => stand(name, [-7, 110][i]));
    return;
  }

  // Wide windows: fill both sides from the owl outward, past the tips of its wings.
  const fill = (names, put) => {
    const used = { left: 0, right: 0 };
    const space = { left: -26 - view.left, right: view.right - 126 };
    for (const name of names) {
      const { wide } = ARTIFACTS[name];
      const side = space.left - used.left >= space.right - used.right ? "left" : "right";
      if (used[side] + wide > space[side]) continue;
      const along = used[side] + wide / 2;
      put(name, side === "left" ? -26 - along : 126 + along);
      used[side] += wide + 6;
    }
  };
  const hook = Math.max(view.top + 7, -10);
  fill(hanging.filter((name) => name !== "crane"), (name, x) => (placed[name] = { x, y: hook, size: 1 }));
  if (hanging.includes("crane")) placed.crane = { x: -6, y: Math.max(view.top + 5, -6), size: 1 };
  const beside = standing.find((name) => ["vase", "hourglass"].includes(name)); // slim enough to stand by the owl
  if (beside) stand(beside, 4);
  fill(standing.filter((name) => name !== beside), stand);
}

/** Move the artifacts for this moment. Returns the magnifier's lens, in pixels. */
function pose() {
  let lens = [0, 0, 0];
  NAMES.forEach((name, i) => {
    const spot = placed[name];
    props.fill(0, i * 4, i * 4 + 4);
    rooms.fill(0, i * 4, i * 4 + 4);
    if (!spot) return;
    const { hangs, wide, tall } = ARTIFACTS[name];
    let { x, y, size } = spot;
    if (name === "crab") {
      const clock = time % 46, walk = (from, to) => smooth(Math.max(0, Math.min(1, (clock - from) / (to - from))));
      if (chosen.scene === "branch") { // climbs up from behind the branch, looks around, and hides again
        const [from, to] = x > 50 ? [90, 81] : [-5, 17], up = walk(4, 6) - walk(40, 42);
        x = from + (to - from) * (walk(6, 14) - walk(30, 38));
        y = branchTop(x) + 9 * (1 - up);
        if (up === 0) size = 0;
      } else { // walks in, waits a while near the owl, and leaves
        const away = view.right + 12;
        x = away + (x - away) * (walk(0, 12) - walk(20, 32));
        y = branchTop(x) + 1.5;
      }
    }
    const lean = hangs
      ? Math.sin(time * 0.8 + i * 2) * 0.045 + Math.sin(time * 0.31 + i) * 0.03
      : Math.atan((branchTop(x + 4) - branchTop(x - 4)) / 8) * 0.5;
    props.set([x, y, size, lean], i * 4);
    if (name !== "crab") rooms.set([x, y + (hangs ? tall : -tall) * size * 0.5, wide * size * 0.5, tall * size * 0.5], i * 4);
    if (name === "magnifier") {
      const [left, bottom, across, up] = framing;
      const px = x - Math.sin(lean) * 31 * size, py = y + Math.cos(lean) * 31 * size;
      lens = [((px - left) / across) * cell[0], ((py - bottom) / up) * cell[1], ((9.6 * size) / across) * cell[0]];
    }
  });
  return lens;
}

// --- Behavior ---------------------------------------------------------------
//
// Owls cannot move their eyes, so they look by turning the whole head: quick,
// smooth moves with long still pauses. They often blink while the head travels.

const body = { yaw: 0, pitch: 0, roll: 0, x: 0, y: 0, wings: 0, fluff: 0, blink: 0 };
const follow = { hand: 0, lean: 0 }; // these trail behind the parts that drive them
let time = 0;
let moves = [];
let nextAct = 1.1;
let lastSpread = 0;
let pointer = { x: 0, y: 0, seen: -99 };

const smooth = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const between = (a, b) => a + Math.random() * (b - a);

function move(part, to, length, delay = 0) {
  moves.push({ part, to, length, start: time + delay });
}

function blink(delay = 0) {
  move("blink", 1, 0.09, delay);
  move("blink", 0, 0.17, delay + 0.12);
}

function face(yaw, pitch, roll = 0, delay = 0) {
  const length = 0.24 + 0.26 * Math.abs(yaw - body.yaw) + 0.3 * Math.abs(roll - body.roll);
  move("yaw", yaw, length, delay);
  move("pitch", pitch, length * 1.1, delay);
  move("roll", roll, length * 1.15, delay);
  move("x", yaw * 2 + roll * 5, length * 1.1, delay);
  move("y", Math.abs(roll) * 2.5 + Math.max(0, pitch) * 4, length * 1.1, delay);
  return length;
}

// Each act returns how long it lasts.
const acts = {
  look(yaw = between(0.3, 0.95) * (body.yaw > 0.1 ? -1 : body.yaw < -0.1 ? 1 : Math.random() < 0.5 ? -1 : 1), pitch = between(-0.1, 0.16)) {
    if (Math.random() < 0.5) blink(0.04);
    return face(yaw, pitch, yaw * between(-0.08, 0.1)) + between(1.0, 2.4);
  },
  watch() { // turn toward the pointer
    const box = canvas.getBoundingClientRect();
    const dx = (pointer.x - box.left - box.width / 2) / (box.width * 0.6);
    const dy = (pointer.y - box.top - box.height * 0.35) / (box.height * 0.8);
    const limit = (v, most) => Math.max(-most, Math.min(most, v));
    return face(limit(dx, 0.95), limit(dy * 0.35, 0.3), limit(dx, 1) * -0.06) + between(0.7, 1.4);
  },
  question(side = Math.random() < 0.5 ? -1 : 1) { // a tilt, a pause, then a little further
    face(side * -0.1, 0.02, side * 0.2);
    face(side * -0.16, 0.08, side * between(0.48, 0.62), 0.85);
    blink(2.0);
    return between(3.1, 3.8);
  },
  rest() {
    blink(0.05);
    return face(between(-0.08, 0.08), 0.03) + between(1.2, 2.2);
  },
  spread() { // crouch, throw the wings wide, beat them slowly, fold
    face(0, 0.1);
    move("y", 2, 0.35);
    move("wings", 1, 0.8, 0.2);
    move("y", -2.5, 0.7, 0.35);
    move("wings", 0.78, 0.45, 1.7);
    move("wings", 1, 0.5, 2.15);
    move("wings", 0.8, 0.45, 3.2);
    move("wings", 1, 0.5, 3.65);
    move("wings", 0, 0.9, 5.0);
    move("y", 0, 0.9, 5.0);
    blink(5.5);
    lastSpread = time + 5.9;
    return 6.5;
  },
  ruffle(delay = 0) { // lift the feathers a little, shake out, smooth down
    move("fluff", 0.3, 0.3, delay);
    for (let i = 0; i < 7; i++) move("roll", (i % 2 ? 1 : -1) * 0.11 * (1 - i / 7), 0.085, delay + 0.22 + i * 0.085);
    move("roll", 0, 0.15, delay + 0.85);
    move("fluff", 0, 0.9, delay + 0.9);
    blink(delay + 0.2);
    return 2.4;
  },
};

// A visitor sees the main movements first. After that the owl pleases itself.
const opening = [["look", -0.8], ["question", -1], ["rest"], ["spread"], ["look", 0.75]];

function chooseAct() {
  const [name, ...values] = opening.shift() ?? [];
  if (name) return acts[name](...values);
  if (time - pointer.seen < 3 && Math.random() < 0.7) return acts.watch();
  if (time - lastSpread > 6 && Math.random() < 0.4) return acts.spread();
  const pick = Math.random();
  if (pick < 0.5) return acts.look();
  if (pick < 0.75) return acts.question();
  return pick < 0.96 ? acts.rest() : acts.ruffle();
}

function step(dt) {
  time += dt;
  if (time > nextAct) nextAct = time + chooseAct();
  moves = moves.filter((m) => {
    if (time < m.start) return true;
    m.from ??= body[m.part];
    const t = Math.min(1, (time - m.start) / m.length);
    body[m.part] = m.from + (m.to - m.from) * smooth(t);
    return t < 1;
  });
  follow.hand += (body.wings - follow.hand) * Math.min(1, dt * 7);
  follow.lean += (body.yaw * 0.5 + body.roll * 1.1 - follow.lean) * Math.min(1, dt * 2.6);
}

function draw(grown = 1) {
  // Small drift, so the owl is never perfectly still.
  const drift = (speed, seed) => Math.sin(time * speed + seed) * Math.sin(time * speed * 0.37 + seed * 2);
  owl.use();
  gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
  gl.viewport(0, 0, ...grid);
  gl.uniform4f(owl.at("frame"), ...framing);
  gl.uniform1f(owl.at("canopy"), chosen.scene === "canopy" ? 1 : 0);
  const lens = pose();
  gl.uniform4fv(owl.at("props"), props);
  gl.uniform4fv(owl.at("rooms"), rooms);
  gl.uniform1f(owl.at("time"), time);
  gl.uniform1f(owl.at("blink"), body.blink);
  gl.uniform1f(owl.at("fluff"), body.fluff);
  gl.uniform1f(owl.at("breath"), Math.sin(time * 1.6) * 0.09);
  gl.uniform1f(owl.at("lean"), follow.lean);
  gl.uniform1f(owl.at("arm"), body.wings);
  gl.uniform1f(owl.at("hand"), follow.hand);
  gl.uniform1f(owl.at("grown"), grown * (farthest / 60 + 0.9));
  gl.uniform3f(owl.at("turned"), body.yaw + drift(0.9, 1) * 0.012, body.pitch + drift(0.7, 4) * 0.012, body.roll + drift(0.6, 2) * 0.01);
  gl.uniform2f(owl.at("shifted"), body.x + follow.lean * 2, body.y + Math.sin(time * 1.6 - 0.5) * 0.05);
  gl.drawArrays(gl.TRIANGLES, 0, 3);

  look.program.use();
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, canvas.width, canvas.height);
  [...maps, glyphs, bigGlyphs].forEach((map, i) => {
    gl.activeTexture(gl.TEXTURE0 + i);
    gl.bindTexture(gl.TEXTURE_2D, map);
  });
  gl.uniform1i(look.program.at("colorMap"), 0);
  gl.uniform1i(look.program.at("wayMap"), 1);
  gl.uniform1i(look.program.at("glyphs"), 2);
  gl.uniform1i(look.program.at("bigGlyphs"), 3);
  gl.uniform3f(look.program.at("lens"), ...lens);
  gl.uniform2f(look.program.at("cell"), ...cell);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.activeTexture(gl.TEXTURE0);
}

// --- Running ----------------------------------------------------------------

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
let frame = 0;
let last = 0;
const born = performance.now();

function tick(now) {
  const dt = last ? Math.min(0.04, (now - last) / 1000) : 0.016;
  last = now;
  step(dt);
  draw(Math.min(1, (now - born) / 1200)); // by the clock, so slow devices don't wait
  frame = requestAnimationFrame(tick);
}

function play() {
  cancelAnimationFrame(frame);
  last = 0;
  frame = requestAnimationFrame(tick);
  button.setAttribute("aria-label", "Pause the owl");
}

function pause() {
  cancelAnimationFrame(frame);
  frame = 0;
  button.setAttribute("aria-label", "Play the owl");
}

/** A still owl with its head tilted, for people who ask for less motion. */
function rest() {
  pause();
  Object.assign(body, { yaw: 0.14, pitch: 0.07, roll: -0.46, x: -2, y: 1.2, wings: 0, fluff: 0, blink: 0 });
  draw();
}

button.addEventListener("click", () => (frame ? pause() : play()));
addEventListener("pointermove", (e) => (pointer = { x: e.clientX, y: e.clientY, seen: time }));
const sizes = new ResizeObserver(() => {
  resize();
  if (!frame) draw();
});
sizes.observe(canvas);
sizes.observe(button);
reducedMotion.addEventListener("change", () => (reducedMotion.matches ? rest() : play()));

apply();
if (reducedMotion.matches) rest();
else play();

// When previewing on your own computer, offer switches for the look and the scene,
// and a checklist of artifacts.
if (["localhost", "127.0.0.1"].includes(location.hostname)) {
  const switches = document.createElement("div");
  switches.className = "switches";
  const refresh = [];
  const change = () => {
    const { owl: look, scene, artifacts } = chosen;
    history.replaceState(null, "", `?owl=${look}&scene=${scene}&artifacts=${artifacts.join(",")}`);
    apply();
    if (!frame) draw();
    refresh.forEach((update) => update());
  };

  for (const [name, options] of Object.entries(CHOICES)) {
    const toggle = document.createElement("button");
    const other = () => options.find((option) => option !== chosen[name]);
    refresh.push(() => (toggle.textContent = `Switch to ${other()}`));
    toggle.addEventListener("click", () => {
      chosen[name] = other();
      change();
    });
    switches.append(toggle);
  }

  const picker = document.createElement("details");
  const list = document.createElement("div");
  picker.innerHTML = "<summary>Artifacts</summary>";
  for (const name of NAMES) {
    const row = document.createElement("label"), tick = document.createElement("input"), note = document.createElement("small");
    tick.type = "checkbox";
    tick.addEventListener("change", () => {
      chosen.artifacts = NAMES.filter((each) => (each === name ? tick.checked : chosen.artifacts.includes(each)));
      change();
    });
    row.append(tick, ARTIFACTS[name].label, note);
    list.append(row);
    refresh.push(() => {
      tick.checked = chosen.artifacts.includes(name);
      const hidden = tick.checked && !placed[name];
      note.textContent = !hidden ? "" : chosen.scene === "branch" && ARTIFACTS[name].hangs ? "canopy only" : "no room here";
    });
  }
  picker.append(list);
  switches.append(picker);
  addEventListener("resize", () => requestAnimationFrame(() => refresh.forEach((update) => update())));
  refresh.forEach((update) => update());
  document.body.append(switches);
}
