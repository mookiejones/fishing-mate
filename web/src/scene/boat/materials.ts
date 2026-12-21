import * as THREE from "three";
import { nonSkidTexture } from "../textures";

// Shared PBR materials. Created lazily (textures need `document`) and reused
// across every boat part so the scene keeps a small material count.

function make() {
  const nonSkid = nonSkidTexture();
  return {
    gelcoat: new THREE.MeshPhysicalMaterial({
      color: "#f4f6f4",
      roughness: 0.22,
      metalness: 0,
      clearcoat: 0.9,
      clearcoatRoughness: 0.12,
      side: THREE.DoubleSide,
    }),
    hullBottom: new THREE.MeshPhysicalMaterial({
      color: "#eef1ee",
      roughness: 0.32,
      clearcoat: 0.5,
      side: THREE.DoubleSide,
    }),
    nonSkid: new THREE.MeshStandardMaterial({
      color: "#e9ece8",
      roughness: 0.78,
      bumpMap: nonSkid,
      bumpScale: 1.2,
      side: THREE.DoubleSide,
    }),
    cockpitSole: new THREE.MeshStandardMaterial({
      color: "#dfe3df",
      roughness: 0.82,
      bumpMap: nonSkid,
      bumpScale: 1.0,
      side: THREE.DoubleSide,
    }),
    liner: new THREE.MeshPhysicalMaterial({ color: "#f1f3f1", roughness: 0.3, clearcoat: 0.6, side: THREE.DoubleSide }),
    rubRail: new THREE.MeshStandardMaterial({ color: "#23272b", roughness: 0.45, metalness: 0.1 }),
    seam: new THREE.LineBasicMaterial({ color: "#9aa3a6", transparent: true, opacity: 0.85 }),
    stainless: new THREE.MeshStandardMaterial({ color: "#d9dee2", roughness: 0.16, metalness: 1 }),
    aluminum: new THREE.MeshStandardMaterial({ color: "#c4cbd0", roughness: 0.32, metalness: 0.9 }),
    cushion: new THREE.MeshStandardMaterial({ color: "#e6e8e4", roughness: 0.68 }),
    cushionPiping: new THREE.MeshStandardMaterial({ color: "#c9cdc8", roughness: 0.6 }),
    smokedAcrylic: new THREE.MeshPhysicalMaterial({
      color: "#26323a",
      roughness: 0.04,
      metalness: 0,
      transparent: true,
      opacity: 0.42,
      clearcoat: 1,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
    blackPlastic: new THREE.MeshStandardMaterial({ color: "#16191c", roughness: 0.42 }),
    blackAnodized: new THREE.MeshStandardMaterial({ color: "#1b1e22", roughness: 0.3, metalness: 0.7 }),
    rubber: new THREE.MeshStandardMaterial({ color: "#121416", roughness: 0.85 }),
    riptideWhite: new THREE.MeshPhysicalMaterial({ color: "#f2f4f3", roughness: 0.28, clearcoat: 0.7 }),
    riptideGrey: new THREE.MeshStandardMaterial({ color: "#9aa3a8", roughness: 0.4, metalness: 0.2 }),
    shaftComposite: new THREE.MeshStandardMaterial({ color: "#e8ebea", roughness: 0.35 }),
    propBlack: new THREE.MeshStandardMaterial({ color: "#1d2024", roughness: 0.5, side: THREE.DoubleSide }),
    suzukiCowl: new THREE.MeshPhysicalMaterial({
      color: "#15171a",
      roughness: 0.18,
      metalness: 0.35,
      clearcoat: 1,
      clearcoatRoughness: 0.06,
    }),
    suzukiLower: new THREE.MeshStandardMaterial({ color: "#2a2d31", roughness: 0.38, metalness: 0.5 }),
    stainlessProp: new THREE.MeshStandardMaterial({ color: "#cfd5da", roughness: 0.12, metalness: 1, side: THREE.DoubleSide }),
    fiberglassSpike: new THREE.MeshPhysicalMaterial({ color: "#f0ead2", roughness: 0.35, clearcoat: 0.4 }),
    cameraBody: new THREE.MeshStandardMaterial({ color: "#f1f2f2", roughness: 0.35 }),
    cameraDome: new THREE.MeshPhysicalMaterial({
      color: "#0d1014",
      roughness: 0.05,
      metalness: 0.2,
      clearcoat: 1,
      transparent: true,
      opacity: 0.9,
    }),
    cable: new THREE.MeshStandardMaterial({ color: "#101214", roughness: 0.7 }),
    cooler: new THREE.MeshStandardMaterial({ color: "#f5f5f1", roughness: 0.55 }),
    coolerLid: new THREE.MeshStandardMaterial({ color: "#5e6b74", roughness: 0.5 }),
  };
}

export type BoatMaterials = ReturnType<typeof make>;

let cache: BoatMaterials | null = null;

export function boatMaterials(): BoatMaterials {
  if (!cache) cache = make();
  return cache;
}
