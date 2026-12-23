import * as THREE from "three";
import { SVGLoader } from "three/addons/loaders/SVGLoader.js";
import { toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";
import { SIGNATURE_PATH, VIEW_BOX } from "./signature-path.js";

// Dark theme of gastongenaud.com (Tailwind slate + sky).
const COLORS = {
  bg: "#0f172a", // slate-900
  accent: "#38bdf8", // sky-400
  accentDeep: "#0369a1", // sky-700
  torch: "#1d4ed8", // blue-700
  light: "#e2e8f0", // slate-200
};

const DEPTH = 22;
const TAU = Math.PI * 2;

const CODE_LINES = [
  "extrude(signature, { depth: 22 })",
  "await expect(page).toHaveTitle(/Gaston/)",
  "npx playwright test --workers=8",
  "kubectl rollout status deploy/runner",
  "signature.rotation.set(x, y, z)",
  "test('turns on three axes', async () => {",
  "expect(report.failed).toBe(0)",
  "helm upgrade --install grid ./grid",
  "for (const agent of agents) guard(agent)",
  "renderer.render(scene, camera)",
  "await page.getByRole('link').click()",
  "const frames = FPS * SECONDS",
];

// Small deterministic PRNG so every render is identical.
function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildSignature() {
  const { paths } = new SVGLoader().parse(
    `<svg xmlns="http://www.w3.org/2000/svg"><path d="${SIGNATURE_PATH}"/></svg>`,
  );
  const shapes = paths.flatMap((path) => SVGLoader.createShapes(path));
  const extruded = new THREE.ExtrudeGeometry(shapes, {
    depth: DEPTH,
    curveSegments: 14,
    bevelEnabled: true,
    bevelThickness: 1.4,
    bevelSize: 0.9,
    bevelSegments: 3,
  });
  const geometry = toCreasedNormals(extruded, Math.PI / 5);
  geometry.translate(
    -(VIEW_BOX.x + VIEW_BOX.width / 2),
    -(VIEW_BOX.y + VIEW_BOX.height / 2),
    -DEPTH / 2,
  );

  const face = new THREE.MeshPhysicalMaterial({
    color: COLORS.accent,
    emissive: COLORS.accent,
    emissiveIntensity: 0.55,
    metalness: 0.15,
    roughness: 0.3,
    clearcoat: 1,
    clearcoatRoughness: 0.15,
    side: THREE.DoubleSide,
  });
  const body = new THREE.MeshPhysicalMaterial({
    color: COLORS.accentDeep,
    emissive: COLORS.torch,
    emissiveIntensity: 0.12,
    metalness: 0.55,
    roughness: 0.28,
    clearcoat: 0.6,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, [face, body]);
  mesh.scale.y = -1; // SVG y axis points down
  return mesh;
}

function codeTexture(text) {
  const size = 44;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  ctx.font = `400 ${size}px "JetBrains Mono"`;
  canvas.width = Math.ceil(ctx.measureText(text).width) + 16;
  canvas.height = size * 1.5;
  ctx.font = `400 ${size}px "JetBrains Mono"`;
  ctx.fillStyle = "#fff";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 8, canvas.height / 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 8;
  return { texture, aspect: canvas.width / canvas.height };
}

// Lines of code spread through a box around the signature. They share its
// rotation, so their parallax is what gives the volume its depth.
function buildCodeVolume() {
  const random = mulberry32(23);
  const group = new THREE.Group();
  CODE_LINES.forEach((text, i) => {
    const { texture, aspect } = codeTexture(text);
    const height = 14 + random() * 3;
    const material = new THREE.MeshBasicMaterial({
      map: texture,
      color: COLORS.accent,
      transparent: true,
      opacity: i % 3 === 0 ? 0.62 : 0.3,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const line = new THREE.Mesh(
      new THREE.PlaneGeometry(height * aspect, height),
      material,
    );
    // Two columns, three rows above and three below. Outer rows sit further
    // back, which keeps them clear of each other and of the card labels
    // whenever the signature faces the viewer.
    const column = i % 2 ? 1 : -1;
    const row = Math.floor(i / 4);
    const band = i % 4 < 2 ? 1 : -1;
    line.position.set(
      column * 165 + (random() - 0.5) * 50,
      band > 0 ? 86 + row * 41 : -88 - row * 34,
      band > 0 ? 140 - row * 145 : 60 - row * 50,
    );
    group.add(line);
  });
  return group;
}

// Studio lighting in brand colors, baked into an environment map.
function buildEnvironment(renderer) {
  const studio = new THREE.Scene();
  studio.background = new THREE.Color("#0b1222");
  const panel = (color, intensity, w, h, position) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(color).multiplyScalar(intensity),
        side: THREE.DoubleSide,
      }),
    );
    mesh.position.set(...position);
    mesh.lookAt(0, 0, 0);
    studio.add(mesh);
  };
  panel(COLORS.light, 9, 6, 1.2, [0, 5, 2]);
  panel(COLORS.accent, 7, 1.6, 6, [-6, 0, 1]);
  panel(COLORS.light, 5, 1, 6, [6, 1, 2]);
  panel(COLORS.torch, 8, 8, 2, [0, -5, -1]);
  panel(COLORS.accent, 3, 5, 5, [0, 1, -7]);
  const pmrem = new THREE.PMREMGenerator(renderer);
  return pmrem.fromScene(studio, 0.03).texture;
}

const quadVertex = `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

// Final composite: background glow + code + light shafts + signature.
const compositeFragment = `
  varying vec2 vUv;
  uniform sampler2D tScene;
  uniform sampler2D tGlow;
  uniform vec3 uBg;
  uniform vec3 uTorch;
  uniform vec2 uLight;
  uniform float uAspect;

  const int SAMPLES = 80;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

  void main() {
    vec2 p = vec2((vUv.x - 0.5) * uAspect, vUv.y - 0.5);
    vec3 color = uBg;
    color += uTorch * 0.05 * smoothstep(1.15, 0.0, length(p - vec2(-0.75, 0.55)));

    // Volumetric shafts: march from the pixel towards the light, gathering
    // whatever the lit signature lets through.
    vec2 stepUv = (uLight - vUv) * 0.62 / float(SAMPLES);
    vec2 uv = vUv + stepUv * hash(gl_FragCoord.xy);
    float decay = 1.0;
    vec3 shafts = vec3(0.0);
    for (int i = 0; i < SAMPLES; i++) {
      shafts += min(texture2D(tGlow, uv).rgb, vec3(0.9)) * decay;
      uv += stepUv;
      decay *= 0.975;
    }
    color += shafts / float(SAMPLES) * 1.35;

    vec4 scene = texture2D(tScene, vUv);
    color = color * (1.0 - scene.a) + scene.rgb;
    gl_FragColor = linearToOutputTexel(vec4(color, 1.0));
  }
`;

const smooth = (x) => x * x * x * (x * (x * 6 - 15) + 10);

// One loop: a full turn around Y, a pause to read it, a full turn around X.
// Each turn leans on the other axes too, so it is never seen flat edge-on, and
// small sine offsets keep the pauses alive.
export function poseAt(t) {
  const progress = (start, end) =>
    Math.min(1, Math.max(0, (t - start) / (end - start)));
  const spinY = progress(0.07, 0.53);
  const spinX = progress(0.57, 0.97);
  const lean = (p) => Math.sin(Math.PI * smooth(p)) ** 2;
  return {
    x: smooth(spinX) * TAU + 0.42 * lean(spinY) + 0.1 * Math.sin(TAU * t * 2 + 0.6),
    y: smooth(spinY) * TAU - 0.5 * lean(spinX) + 0.14 * Math.sin(TAU * t),
    z: 0.16 * lean(spinY) - 0.12 * lean(spinX) + 0.05 * Math.sin(TAU * t + 1.1),
  };
}

export async function createScene(canvas, { width, height, pixelRatio }) {
  await Promise.all([
    document.fonts.load('400 44px "JetBrains Mono"'),
    document.fonts.ready,
  ]);

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(width, height, false);

  const camera = new THREE.PerspectiveCamera(28, width / height, 100, 4000);
  camera.position.set(0, 0, 900);

  const scene = new THREE.Scene();
  scene.environment = buildEnvironment(renderer);
  scene.fog = new THREE.Fog(COLORS.bg, 800, 1180);

  const key = new THREE.DirectionalLight(COLORS.light, 2.2);
  key.position.set(-300, 420, 700);
  const rim = new THREE.DirectionalLight(COLORS.accent, 3);
  rim.position.set(400, -200, -500);
  scene.add(key, rim);

  const rig = new THREE.Group();
  const signature = buildSignature();
  const code = buildCodeVolume();
  rig.add(signature, code);
  scene.add(rig);

  const w = Math.round(width * pixelRatio);
  const h = Math.round(height * pixelRatio);
  const target = (tw, th, samples) =>
    new THREE.WebGLRenderTarget(tw, th, {
      type: THREE.HalfFloatType,
      samples,
    });
  const sceneTarget = target(w, h, 4);
  const glowTarget = target(w >> 1, h >> 1, 0);

  const composite = new THREE.ShaderMaterial({
    vertexShader: quadVertex,
    fragmentShader: compositeFragment,
    depthTest: false,
    uniforms: {
      tScene: { value: sceneTarget.texture },
      tGlow: { value: glowTarget.texture },
      uBg: { value: new THREE.Color(COLORS.bg) },
      uTorch: { value: new THREE.Color(COLORS.torch) },
      uLight: { value: new THREE.Vector2(0.5, 0.62) },
      uAspect: { value: width / height },
    },
  });
  const quadScene = new THREE.Scene();
  quadScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), composite));
  const quadCamera = new THREE.Camera();

  renderer.setClearColor(0x000000, 0);

  return function renderAt(t) {
    const pose = poseAt(t);
    rig.rotation.set(pose.x, pose.y, pose.z, "XYZ");

    code.visible = false;
    renderer.setRenderTarget(glowTarget);
    renderer.clear();
    renderer.render(scene, camera);

    code.visible = true;
    renderer.setRenderTarget(sceneTarget);
    renderer.clear();
    renderer.render(scene, camera);

    renderer.setRenderTarget(null);
    renderer.render(quadScene, quadCamera);
  };
}
