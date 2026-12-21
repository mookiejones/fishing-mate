import { memo, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { dayboardTexture, seededRandom } from "../textures";
import { CRAB_BUOYS, ISLANDS, MARKERS, type Island, type Marker } from "./layout";

interface Blob {
  pos: THREE.Vector3;
  scale: THREE.Vector3;
  rotY: number;
  color: THREE.Color;
}

const CANOPY_GREENS = ["#2f5d2a", "#3c6e2f", "#4a7a34", "#2a4f27", "#5a8a3a", "#36652d"];

function islandParts(island: Island) {
  const rand = seededRandom(island.seed * 9973);
  const canopy: Blob[] = [];
  const roots: Blob[] = [];
  const trunks: Blob[] = [];
  const count = Math.round(island.r * 3.2);
  for (let i = 0; i < count; i += 1) {
    const a = rand() * Math.PI * 2;
    const rr = Math.sqrt(rand()) * island.r * 0.92;
    const edge = rr / island.r;
    const s = 2.2 + rand() * 2.6;
    const height = 1.6 + (1 - edge) * 3.2 + rand() * 1.2;
    canopy.push({
      pos: new THREE.Vector3(island.x + Math.cos(a) * rr, height, island.z + Math.sin(a) * rr),
      scale: new THREE.Vector3(s, s * (0.55 + rand() * 0.25), s),
      rotY: rand() * Math.PI,
      color: new THREE.Color(CANOPY_GREENS[Math.floor(rand() * CANOPY_GREENS.length)]).multiplyScalar(0.85 + rand() * 0.3),
    });
    if (rand() < 0.35) {
      trunks.push({
        pos: new THREE.Vector3(island.x + Math.cos(a) * rr, height / 2, island.z + Math.sin(a) * rr),
        scale: new THREE.Vector3(1, height, 1),
        rotY: 0,
        color: new THREE.Color("#4a3a2a"),
      });
    }
  }
  const rootCount = Math.round(island.r * 4.5);
  for (let i = 0; i < rootCount; i += 1) {
    const a = rand() * Math.PI * 2;
    const rr = island.r * (0.86 + rand() * 0.16);
    const s = 0.45 + rand() * 0.6;
    roots.push({
      pos: new THREE.Vector3(island.x + Math.cos(a) * rr, -0.12, island.z + Math.sin(a) * rr),
      scale: new THREE.Vector3(s, s * (0.9 + rand() * 0.8), s),
      rotY: -a + (rand() - 0.5) * 0.8,
      color: new THREE.Color("#3b2c20").multiplyScalar(0.8 + rand() * 0.4),
    });
  }
  return { canopy, roots, trunks };
}

function Instanced({
  items,
  geometry,
  material,
  castShadow = false,
}: {
  items: Blob[];
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  castShadow?: boolean;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const obj = new THREE.Object3D();
    items.forEach((it, i) => {
      obj.position.copy(it.pos);
      obj.scale.copy(it.scale);
      obj.rotation.set(0, it.rotY, 0);
      obj.updateMatrix();
      mesh.setMatrixAt(i, obj.matrix);
      mesh.setColorAt(i, it.color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [items]);
  return <instancedMesh ref={ref} args={[geometry, material, items.length]} castShadow={castShadow} frustumCulled={false} />;
}

function islandGround(island: Island): THREE.BufferGeometry {
  const rand = seededRandom(island.seed * 31337);
  const geom = new THREE.CylinderGeometry(island.r * 1.02, island.r * 1.12, 0.5, 40, 1);
  const pos = geom.attributes.position;
  const offsets = Array.from({ length: 41 }, () => 0.85 + rand() * 0.3);
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const a = Math.atan2(z, x);
    const k = offsets[Math.round(((a + Math.PI) / (Math.PI * 2)) * 40)];
    pos.setX(i, x * k);
    pos.setZ(i, z * k);
  }
  geom.computeVertexNormals();
  return geom;
}

function Islands() {
  const parts = useMemo(() => {
    const all = ISLANDS.map(islandParts);
    return {
      canopy: all.flatMap((p) => p.canopy),
      roots: all.flatMap((p) => p.roots),
      trunks: all.flatMap((p) => p.trunks),
    };
  }, []);
  const res = useMemo(() => {
    const canopyGeom = new THREE.IcosahedronGeometry(1, 1);
    const rootGeom = new THREE.TorusGeometry(1, 0.045, 5, 10, Math.PI);
    const trunkGeom = new THREE.CylinderGeometry(0.09, 0.14, 1, 6);
    return {
      canopyGeom,
      rootGeom,
      trunkGeom,
      leaf: new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }),
      bark: new THREE.MeshStandardMaterial({ roughness: 0.95 }),
      ground: new THREE.MeshStandardMaterial({ color: "#6b5a3e", roughness: 1 }),
      grounds: ISLANDS.map(islandGround),
    };
  }, []);
  return (
    <group>
      {ISLANDS.map((isl, i) => (
        <mesh key={isl.seed} geometry={res.grounds[i]} material={res.ground} position={[isl.x, -0.05, isl.z]} receiveShadow />
      ))}
      <Instanced items={parts.canopy} geometry={res.canopyGeom} material={res.leaf} castShadow />
      <Instanced items={parts.roots} geometry={res.rootGeom} material={res.bark} />
      <Instanced items={parts.trunks} geometry={res.trunkGeom} material={res.bark} />
    </group>
  );
}

/** Distant mainland / barrier-island tree line so the horizon is not empty. */
function TreeLine() {
  const items = useMemo(() => {
    const rand = seededRandom(424242);
    const out: Blob[] = [];
    for (let i = 0; i < 260; i += 1) {
      const a = (i / 260) * Math.PI * 2 + rand() * 0.02;
      const r = 430 + rand() * 50;
      const s = 9 + rand() * 12;
      out.push({
        pos: new THREE.Vector3(Math.cos(a) * r, s * 0.35, Math.sin(a) * r),
        scale: new THREE.Vector3(s * 1.4, s * (0.6 + rand() * 0.5), s * 1.4),
        rotY: rand() * Math.PI,
        color: new THREE.Color(CANOPY_GREENS[i % CANOPY_GREENS.length]).multiplyScalar(0.7 + rand() * 0.2),
      });
    }
    return out;
  }, []);
  const res = useMemo(
    () => ({ geom: new THREE.IcosahedronGeometry(1, 0), mat: new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }) }),
    [],
  );
  return <Instanced items={items} geometry={res.geom} material={res.mat} />;
}

function ChannelMarker({ marker }: { marker: Marker }) {
  const tex = useMemo(() => dayboardTexture(marker.kind, marker.label), [marker.kind, marker.label]);
  return (
    <group position={[marker.x, 0, marker.z]}>
      <mesh position={[0, 1.4, 0]} castShadow>
        <cylinderGeometry args={[0.14, 0.16, 4.6, 10]} />
        <meshStandardMaterial color="#6e5a44" roughness={0.95} />
      </mesh>
      <mesh position={[0, -0.02, 0]}>
        <cylinderGeometry args={[0.2, 0.2, 0.2, 10]} />
        <meshStandardMaterial color="#38402c" roughness={1} />
      </mesh>
      {[0, Math.PI].map((r) => (
        <mesh key={r} position={[Math.sin(r) * 0.17, 3.15, Math.cos(r) * 0.17]} rotation={[0, r, 0]}>
          <planeGeometry args={[1.25, 1.25]} />
          <meshStandardMaterial map={tex} transparent alphaTest={0.5} roughness={0.5} side={THREE.FrontSide} />
        </mesh>
      ))}
    </group>
  );
}

function CrabTrapBuoys() {
  const refs = useRef<(THREE.Group | null)[]>([]);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    refs.current.forEach((g, i) => {
      if (!g) return;
      g.position.y = Math.sin(t * 1.4 + i * 1.7) * 0.035 + 0.04;
      g.rotation.z = Math.sin(t * 1.1 + i) * 0.12;
      g.rotation.x = Math.cos(t * 0.9 + i * 0.6) * 0.1;
    });
  });
  return (
    <>
      {CRAB_BUOYS.map((b, i) => (
        <group key={`${b.x}-${b.z}`} position={[b.x, 0, b.z]}>
          <group ref={(el) => (refs.current[i] = el)}>
            <mesh position={[0, 0.06, 0]} castShadow>
              <capsuleGeometry args={[0.11, 0.12, 6, 14]} />
              <meshStandardMaterial color={b.colors[0]} roughness={0.6} />
            </mesh>
            <mesh position={[0, 0.07, 0]}>
              <cylinderGeometry args={[0.113, 0.113, 0.05, 14]} />
              <meshStandardMaterial color={b.colors[1]} roughness={0.6} />
            </mesh>
            <mesh position={[0, 0.27, 0]}>
              <cylinderGeometry args={[0.012, 0.012, 0.18, 6]} />
              <meshStandardMaterial color="#e8e2d0" roughness={0.8} />
            </mesh>
          </group>
        </group>
      ))}
    </>
  );
}

function Lagoon() {
  return (
    <group>
      <Islands />
      <TreeLine />
      {MARKERS.map((m) => (
        <ChannelMarker key={`${m.kind}-${m.label}`} marker={m} />
      ))}
      <CrabTrapBuoys />
    </group>
  );
}

export default memo(Lagoon);
