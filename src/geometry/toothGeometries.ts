import * as THREE from 'three';
import type { ToothCategory } from '../types/dental';

const crownCache = new Map<ToothCategory, THREE.BufferGeometry>();
const dentinCache = new Map<ToothCategory, THREE.BufferGeometry>();
const rootCache = new Map<number, THREE.BufferGeometry[]>();

export function getCrownGeometry(category: ToothCategory): THREE.BufferGeometry {
  if (crownCache.has(category)) return crownCache.get(category)!;

  const dims: Record<ToothCategory, [number, number, number]> = {
    incisor: [0.64, 0.90, 0.44],
    canine: [0.65, 0.98, 0.54],
    premolar: [0.70, 0.78, 0.74],
    molar: [0.95, 0.78, 0.88],
  };

  const [w, h, d] = dims[category];
  // 42x42x42 grid eliminates polygonal faceting for silky ceramic reflections
  const geo = new THREE.BoxGeometry(w, h, d, 42, 42, 42);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const nx = v.x / (w * 0.5); // -1..1 mesio-distal
    const ny = v.y / (h * 0.5); // -1 cervical .. +1 occlusal/incisal
    const nz = v.z / (d * 0.5); // -1 lingual .. +1 buccal/labial

    const hNorm = (ny + 1) * 0.5; // 0..1

    // Smooth super-ellipsoid rounding so no sharp box edges remain
    const r2 = nx * nx * nz * nz;
    const radialRound = 1.0 - 0.23 * r2;
    const topEdgeRound = ny > 0.72 ? 1.0 - Math.pow((ny - 0.72) / 0.28, 2) * 0.08 : 1.0;

    // Anatomical emergence profile from cemento-enamel junction (CEJ)
    const cervicalConstriction = hNorm < 0.32 ? 0.74 + (hNorm / 0.32) * 0.26 : 1.0;
    const anatomicalEquator = Math.sin(Math.pow(hNorm, 0.85) * Math.PI) * 0.14;

    let x = v.x * radialRound * topEdgeRound * cervicalConstriction * (1 + anatomicalEquator);
    let y = v.y;
    let z = v.z * radialRound * topEdgeRound * cervicalConstriction * (1 + anatomicalEquator);

    // Scalloped CEJ curvature at base of crown
    if (ny < -0.65) {
      y += 0.055 * (1.0 - nx * nx) * (( -0.65 - ny ) / 0.35);
    }

    if (category === 'incisor') {
      // Taper cleanly to a translucent chisel incisal edge
      const bladeTaper = hNorm > 0.22 ? 1.0 - Math.pow((hNorm - 0.22) / 0.78, 1.15) * 0.80 : 1.0;
      z *= bladeTaper;

      // Convex labial bow + subtle vertical developmental depressions
      if (nz > 0) {
        z += 0.045 * Math.sin(hNorm * Math.PI) * (1.0 - 0.5 * nx * nx);
        z -= 0.012 * Math.cos(nx * Math.PI * 2.5) * hNorm;
      } else if (hNorm > 0.25) {
        // Concave lingual fossa with raised marginal ridges & basal cingulum
        const fossa = Math.sin(((hNorm - 0.25) / 0.75) * Math.PI) * Math.max(0, 1.0 - Math.pow(nx * 1.25, 2));
        z += 0.075 * fossa;
      }
      // Subtle rounded incisal angles + faint mamelon undulation
      if (ny > 0.65) {
        y -= Math.pow(Math.abs(nx), 3.2) * 0.075 * ((ny - 0.65) / 0.35);
        y += Math.cos(nx * Math.PI * 3.0) * 0.008 * ((ny - 0.65) / 0.35);
      }
    } else if (category === 'canine') {
      const bladeTaper = hNorm > 0.28 ? 1.0 - Math.pow((hNorm - 0.28) / 0.72, 1.15) * 0.66 : 1.0;
      z *= bladeTaper;
      // Prominent labial median ridge
      if (nz > 0) {
        z += 0.055 * Math.exp(-nx * nx * 3.0) * Math.sin(hNorm * Math.PI);
      }
      // Pointed canine cusp tip with mesial & distal cusp slopes
      if (ny > 0.15) {
        const wCusp = (ny - 0.15) / 0.85;
        const cuspCone = Math.cos(nx * Math.PI * 0.48) * (1.0 - Math.abs(nz) * 0.25);
        y += wCusp * (cuspCone * 0.24 - 0.06);
      }
    } else if (category === 'premolar') {
      // Bicuspid: sharp buccal cusp + slightly shorter rounded lingual cusp + mesio-distal central sulcus
      if (ny > 0.10) {
        const wTop = Math.pow((ny - 0.10) / 0.90, 1.25);
        const buccalHeight = nz > 0 ? 1.12 : 0.86;
        const cusps = Math.sin(Math.abs(nz) * Math.PI * 0.80) * (1.0 - 0.38 * nx * nx) * buccalHeight;
        const sulcus = Math.exp(-Math.pow(nz * 5.2, 2)) * 0.11;
        const marginalRidge = Math.pow(Math.abs(nx), 4) * 0.055;
        y += wTop * (cusps * 0.20 - sulcus + marginalRidge);
      }
    } else {
      // 4-Cusp Anatomical Molar with developmental buccal/lingual groove & deep central fossa
      const wallGroove = Math.exp(-Math.pow(nx * 3.8, 2)) * 0.04 * Math.max(0, hNorm - 0.25);
      z -= Math.sign(z) * wallGroove;

      if (ny > 0.10) {
        const wTop = Math.pow((ny - 0.10) / 0.90, 1.25);
        const fourCusps =
          Math.sin(Math.abs(nx) * Math.PI * 0.76) * Math.sin(Math.abs(nz) * Math.PI * 0.76);
        const cruciateFissure =
          (Math.exp(-Math.pow(nx * 5.0, 2)) + Math.exp(-Math.pow(nz * 5.0, 2))) * 0.095;
        const obliqueRidge = Math.exp(-Math.pow((nx + nz) * 2.8, 2)) * 0.035;
        const perimeterRim = Math.pow(Math.max(Math.abs(nx), Math.abs(nz)), 3.5) * 0.045;
        y += wTop * (fourCusps * 0.22 - cruciateFissure + obliqueRidge + perimeterRim);
      }
    }

    pos.setXYZ(i, x, y, z);
  }

  geo.computeVertexNormals();
  crownCache.set(category, geo);
  return geo;
}

export function getDentinGeometry(category: ToothCategory): THREE.BufferGeometry {
  if (dentinCache.has(category)) return dentinCache.get(category)!;
  const inner = getCrownGeometry(category).clone();
  inner.scale(0.76, 0.79, 0.76);
  dentinCache.set(category, inner);
  return inner;
}

export function getRootGeometries(rootCount: 1 | 2 | 3): THREE.BufferGeometry[] {
  if (rootCache.has(rootCount)) return rootCache.get(rootCount)!;

  const makeRoot = (offsetX: number, offsetZ: number, bendX: number, length = 1.08, radius = 0.20) => {
    const geo = new THREE.CylinderGeometry(radius, 0.028, length, 24, 24);
    const pos = geo.attributes.position;
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const t = (length * 0.5 - v.y) / length;
      const curve = Math.pow(t, 2.1) * bendX;
      const rootFluting = 1.0 - 0.14 * Math.sin(t * Math.PI);
      pos.setXYZ(
        i,
        v.x * 0.80 * rootFluting + offsetX + curve,
        v.y - length * 0.5,
        v.z * 0.96 + offsetZ * t
      );
    }
    geo.computeVertexNormals();
    return geo;
  };

  const list =
    rootCount === 1
      ? [makeRoot(0, 0, -0.07, 1.16, 0.21)]
      : rootCount === 2
      ? [makeRoot(0.20, 0, -0.09, 1.10, 0.17), makeRoot(-0.20, 0, -0.06, 1.06, 0.16)]
      : [
          makeRoot(0.20, 0.14, -0.09, 1.08, 0.16),
          makeRoot(-0.20, 0.14, -0.06, 1.05, 0.15),
          makeRoot(0.0, -0.18, -0.05, 1.14, 0.17),
        ];

  rootCache.set(rootCount, list);
  return list;
}

// Scalloped Anatomical Gingiva / Alveolar Ridge with Natural Interdental Papillae Waves
export function createArchBandGeometry(
  radiusScale: number,
  tubeRadius: number,
  yOffset: number,
  scallopDirection: -1 | 0 | 1 = 0
): THREE.BufferGeometry {
  const points: THREE.Vector3[] = [];
  const steps = 48;
  const widthR = 2.85 * radiusScale;
  const depthR = 3.65 * radiusScale;

  for (let i = 0; i <= steps; i++) {
    const theta = -1.50 + (i / steps) * 3.00;
    const x = Math.sin(theta) * widthR;
    const z = Math.cos(theta) * depthR - 1.35 * radiusScale;
    points.push(new THREE.Vector3(x, yOffset, z));
  }

  const curve = new THREE.CatmullRomCurve3(points);
  const geo = new THREE.TubeGeometry(curve, 112, tubeRadius, 24, false);

  if (scallopDirection !== 0) {
    // Sculpt wavy interdental papillae peaks along the gum margin & flatten mucosal flank
    const pos = geo.attributes.position;
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const angleAroundArch = Math.atan2(v.x, v.z + 1.35 * radiusScale);
      const towardCrowns = (v.y - yOffset) * scallopDirection;
      if (towardCrowns > 0) {
        // 16 tooth-socketfestooned gingival waves across the arch
        const papillaWave = Math.cos(angleAroundArch * 10.8) * 0.085;
        v.y += scallopDirection * papillaWave * (towardCrowns / tubeRadius);
      }
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    geo.computeVertexNormals();
  }

  return geo;
}
