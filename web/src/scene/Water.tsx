import { useMemo, useRef, type MutableRefObject } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { BoatPose } from "./pose";
import { localToWorld } from "./pose";
import { CHANNEL, ISLANDS, SUN_DIRECTION } from "./world/layout";
import { HALF_LOA } from "./boat/hullGeometry";

export const FOG_NEAR = 170;
export const FOG_FAR = 560;
export const HORIZON_COLOR = "#cfe6f2";

const TRAIL_POINTS = 40;
const TRAIL_INTERVAL_S = 0.12;
const TRAIL_MAX_AGE_S = 14;

export interface WakeInput {
  enabled: boolean;
  propOn: boolean;
  propSpeed: number;
  deployed: boolean;
}

const vertexShader = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorld;
  float swell(vec2 p, float t) {
    return sin(p.x * 0.21 + t * 0.9) * 0.022
      + sin(p.y * 0.17 - t * 0.7) * 0.018
      + sin((p.x + p.y) * 0.41 + t * 1.6) * 0.008;
  }
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    world.y += swell(world.xz, uTime);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragmentShader = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uSkyTop;
  uniform vec3 uHorizon;
  uniform vec3 uShallow;
  uniform vec3 uEmerald;
  uniform vec3 uDeep;
  uniform vec3 uSand;
  uniform vec3 uGrass;
  uniform vec4 uIslands[${ISLANDS.length}];
  uniform vec3 uChannel;
  uniform vec4 uTrail[${TRAIL_POINTS}];
  uniform int uTrailCount;
  uniform vec4 uBoat;
  uniform vec4 uPropWash;
  uniform float uFogNear;
  uniform float uFogFar;
  varying vec3 vWorld;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 11.7; a *= 0.5; }
    return v;
  }
  float ripple(vec2 p, float t) {
    return fbm(p * 0.9 + vec2(t * 0.35, t * 0.22)) * 0.6 + fbm(p * 2.3 - vec2(t * 0.5, -t * 0.3)) * 0.4;
  }

  float islandDistance(vec2 p) {
    float d = 1e5;
    for (int i = 0; i < ${ISLANDS.length}; i++) {
      vec4 isl = uIslands[i];
      float wobble = (noise(p * 0.08 + isl.w * 7.0) - 0.5) * isl.z * 0.35;
      d = min(d, length(p - isl.xy) - isl.z - wobble);
    }
    return d;
  }

  float waterDepth(vec2 p, float islandD) {
    float base = 1.25 + (fbm(p * 0.02) - 0.5) * 0.9;
    float flats = mix(0.15, base, smoothstep(0.0, 26.0, islandD));
    float inChannel = smoothstep(uChannel.x - 4.0, uChannel.x + 2.0, p.y) * (1.0 - smoothstep(uChannel.y - 2.0, uChannel.y + 4.0, p.y));
    return max(0.05, flats + inChannel * uChannel.z);
  }

  float segDist(vec2 p, vec2 a, vec2 b, out float t) {
    vec2 ab = b - a;
    t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0);
    return length(p - (a + ab * t));
  }

  float wakeFoam(vec2 p) {
    if (uTrailCount < 2) return 0.0;
    if (length(p - uBoat.xy) > 90.0) return 0.0;
    float foam = 0.0;
    for (int i = 0; i < ${TRAIL_POINTS - 1}; i++) {
      if (i >= uTrailCount - 1) break;
      vec4 a = uTrail[i];
      vec4 b = uTrail[i + 1];
      float t;
      float d = segDist(p, a.xy, b.xy, t);
      float age = mix(a.z, b.z, t);
      float strength = mix(a.w, b.w, t) * exp(-age * 0.28);
      if (strength < 0.01) continue;
      float width = 0.85 + age * 0.75;
      float breakup = noise(p * 3.2 + vec2(uTime * 0.6, age));
      float wash = smoothstep(width * 0.6, 0.0, d) * (0.55 + 0.45 * breakup) * exp(-age * 0.45);
      float arms = smoothstep(0.42 + age * 0.04, 0.0, abs(d - width)) * (0.4 + 0.6 * breakup);
      foam = max(foam, (wash + arms * 0.8) * strength);
    }
    return clamp(foam, 0.0, 1.0);
  }

  void main() {
    vec2 p = vWorld.xz;
    float t = uTime;
    float islandD = islandDistance(p);
    if (islandD < -0.5) discard;
    float depth = waterDepth(p, islandD);

    float e = 0.15;
    float h = ripple(p, t);
    float hx = ripple(p + vec2(e, 0.0), t);
    float hz = ripple(p + vec2(0.0, e), t);
    float calm = mix(0.35, 1.0, smoothstep(0.0, 10.0, islandD));
    vec3 n = normalize(vec3(-(hx - h) / e * 0.11 * calm, 1.0, -(hz - h) / e * 0.11 * calm));

    vec3 viewDir = normalize(cameraPosition - vWorld);
    float dist = length(cameraPosition - vWorld);

    // Visible bottom: sand flats with seagrass patches, absorbed by depth.
    float grass = smoothstep(0.5, 0.68, fbm(p * 0.09 + 3.0));
    vec2 caustUv = p * 1.6 + n.xz * 2.0;
    float caustics = pow(noise(caustUv + t * 0.4) * noise(caustUv * 1.3 - t * 0.3), 2.0) * 1.6;
    vec3 bottom = mix(uSand, uGrass, grass * smoothstep(0.35, 0.9, depth));
    bottom += caustics * (1.0 - smoothstep(0.2, 2.2, depth)) * 0.35;
    vec3 tint = mix(uShallow, uEmerald, smoothstep(0.35, 1.5, depth));
    tint = mix(tint, uDeep, smoothstep(1.6, 3.2, depth));
    float absorb = clamp(1.0 - exp(-depth * 1.05) + 0.18, 0.0, 1.0);
    vec3 col = mix(bottom * vec3(0.82, 0.96, 0.93), tint, absorb);

    // Fresnel sky reflection.
    vec3 r = reflect(-viewDir, n);
    vec3 sky = mix(uHorizon, uSkyTop, clamp(r.y * 1.6, 0.0, 1.0));
    float fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, viewDir), 0.0), 5.0);
    col = mix(col, sky, clamp(fres, 0.0, 0.85));

    // Sun specular plus high-frequency glitter.
    vec3 hv = normalize(uSunDir + viewDir);
    float ndh = max(dot(n, hv), 0.0);
    float spec = pow(ndh, 220.0) * 2.6;
    float glitter = step(0.93, noise(p * 9.0 + t * 1.7)) * pow(ndh, 60.0) * 3.0;
    col += uSunColor * (spec + glitter);

    // Shoreline lapping foam, prop wash, and wake.
    float shore = smoothstep(1.6, 0.0, islandD) * (0.55 + 0.45 * sin(islandD * 6.0 - t * 2.2)) * noise(p * 2.0 + t * 0.3);
    float wash = 0.0;
    if (uPropWash.z > 0.0) {
      float d = length(p - uPropWash.xy);
      wash = smoothstep(0.9 + uPropWash.z * 0.6, 0.0, d) * (0.4 + 0.6 * noise(p * 5.0 + t * 3.0)) * uPropWash.z;
    }
    float foam = max(max(shore * 0.6, wash), wakeFoam(p));
    col = mix(col, vec3(0.97, 0.99, 1.0), foam * 0.85);

    float fog = smoothstep(uFogNear, uFogFar, dist);
    col = mix(col, uHorizon, fog);
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export default function Water({ pose, wake }: { pose: MutableRefObject<BoatPose>; wake: MutableRefObject<WakeInput> }) {
  const trail = useRef<THREE.Vector4[]>([]);
  const lastSample = useRef(0);
  const tmp = useRef(new THREE.Vector3());
  const material = useMemo(() => {
    const sun = new THREE.Vector3(...SUN_DIRECTION).normalize();
    return new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: sun },
        uSunColor: { value: new THREE.Color("#fff3d6") },
        uSkyTop: { value: new THREE.Color("#4f9fd8") },
        uHorizon: { value: new THREE.Color(HORIZON_COLOR) },
        uShallow: { value: new THREE.Color("#5fe0cf") },
        uEmerald: { value: new THREE.Color("#1f9e86") },
        uDeep: { value: new THREE.Color("#0f6474") },
        uSand: { value: new THREE.Color("#e8d9ad") },
        uGrass: { value: new THREE.Color("#5c6a3a") },
        uIslands: { value: ISLANDS.map((i) => new THREE.Vector4(i.x, i.z, i.r, i.seed)) },
        uChannel: { value: new THREE.Vector3(CHANNEL.zMin, CHANNEL.zMax, CHANNEL.depthBonus) },
        uTrail: { value: Array.from({ length: TRAIL_POINTS }, () => new THREE.Vector4()) },
        uTrailCount: { value: 0 },
        uBoat: { value: new THREE.Vector4() },
        uPropWash: { value: new THREE.Vector4() },
        uFogNear: { value: FOG_NEAR },
        uFogFar: { value: FOG_FAR },
      },
    });
  }, []);

  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime;
    const u = material.uniforms;
    u.uTime.value = t;
    const p = pose.current;
    u.uBoat.value.set(p.x, p.z, p.yaw, p.speedMps);

    const pts = trail.current;
    for (const pt of pts) pt.z += dt;
    while (pts.length && pts[pts.length - 1].z > TRAIL_MAX_AGE_S) pts.pop();
    const stern = localToWorld(p, tmp.current.set(0, 0, HALF_LOA - 0.2));
    const strength = wake.current.enabled ? THREE.MathUtils.clamp(p.speedMps / 2.2, 0, 1) : 0;
    if (t - lastSample.current > TRAIL_INTERVAL_S) {
      lastSample.current = t;
      pts.unshift(new THREE.Vector4(stern.x, stern.z, 0, strength));
      if (pts.length > TRAIL_POINTS) pts.length = TRAIL_POINTS;
    } else if (pts.length) {
      pts[0].set(stern.x, stern.z, 0, strength);
    }
    const arr = u.uTrail.value as THREE.Vector4[];
    for (let i = 0; i < TRAIL_POINTS; i += 1) {
      if (i < pts.length) arr[i].copy(pts[i]);
    }
    u.uTrailCount.value = pts.length;

    const w = wake.current;
    const bow = localToWorld(p, tmp.current.set(-0.16, 0, -HALF_LOA + 0.05));
    const washStrength = w.enabled && w.propOn && w.deployed ? 0.25 + Math.min(w.propSpeed, 10) * 0.07 : 0;
    u.uPropWash.value.set(bow.x, bow.z, washStrength, 0);
  });

  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} material={material} receiveShadow={false} frustumCulled={false}>
      <planeGeometry args={[1400, 1400, 220, 220]} />
    </mesh>
  );
}
