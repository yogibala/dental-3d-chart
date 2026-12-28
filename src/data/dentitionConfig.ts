import type {
  AgeGroup,
  ClinicalDepth,
  PulpState,
  SurfaceCondition,
  ToothCategory,
  ToothClinicalState,
  ToothDescriptor,
  ToothSurface,
  WholeToothStatus,
} from '../types/dental';

export const DEFAULT_TOOTH_STATE: ToothClinicalState = {
  wholeStatus: 'present',
  surfaces: {},
  deepestLayer: 'dentin',
  pulpStatus: 'normal',
  periapicalAbscess: { present: false, diameterMm: 0 },
  periodontalPocketMm: 2,
  clinicalNecessity: 'therapeutic',
};

interface RawSlot {
  index: number; // 1 (central incisor) to 8 (3rd molar)
  label: string;
  category: ToothCategory;
  upperRoots: 1 | 2 | 3;
  lowerRoots: 1 | 2 | 3;
  scale: number;
}

const ADULT_SLOTS: RawSlot[] = [
  { index: 1, label: 'Central Incisor', category: 'incisor', upperRoots: 1, lowerRoots: 1, scale: 0.88 },
  { index: 2, label: 'Lateral Incisor', category: 'incisor', upperRoots: 1, lowerRoots: 1, scale: 0.80 },
  { index: 3, label: 'Canine', category: 'canine', upperRoots: 1, lowerRoots: 1, scale: 0.92 },
  { index: 4, label: '1st Premolar', category: 'premolar', upperRoots: 2, lowerRoots: 1, scale: 0.88 },
  { index: 5, label: '2nd Premolar', category: 'premolar', upperRoots: 1, lowerRoots: 1, scale: 0.88 },
  { index: 6, label: '1st Molar', category: 'molar', upperRoots: 3, lowerRoots: 2, scale: 1.06 },
  { index: 7, label: '2nd Molar', category: 'molar', upperRoots: 3, lowerRoots: 2, scale: 1.00 },
  { index: 8, label: '3rd Molar (Wisdom)', category: 'molar', upperRoots: 3, lowerRoots: 2, scale: 0.92 },
];

const PRIMARY_SLOTS: RawSlot[] = [
  { index: 1, label: 'Primary Central Incisor', category: 'incisor', upperRoots: 1, lowerRoots: 1, scale: 0.72 },
  { index: 2, label: 'Primary Lateral Incisor', category: 'incisor', upperRoots: 1, lowerRoots: 1, scale: 0.68 },
  { index: 3, label: 'Primary Canine', category: 'canine', upperRoots: 1, lowerRoots: 1, scale: 0.76 },
  { index: 4, label: 'Primary 1st Molar', category: 'molar', upperRoots: 3, lowerRoots: 2, scale: 0.86 },
  { index: 5, label: 'Primary 2nd Molar', category: 'molar', upperRoots: 3, lowerRoots: 2, scale: 0.92 },
];

// Universal numbering lookup from FDI
const FDI_TO_UNIVERSAL: Record<string, string> = {
  '18': '1', '17': '2', '16': '3', '15': '4', '14': '5', '13': '6', '12': '7', '11': '8',
  '21': '9', '22': '10', '23': '11', '24': '12', '25': '13', '26': '14', '27': '15', '28': '16',
  '38': '17', '37': '18', '36': '19', '35': '20', '34': '21', '33': '22', '32': '23', '31': '24',
  '41': '25', '42': '26', '43': '27', '44': '28', '45': '29', '46': '30', '47': '31', '48': '32',
  '55': 'A', '54': 'B', '53': 'C', '52': 'D', '51': 'E',
  '61': 'F', '62': 'G', '63': 'H', '64': 'I', '65': 'J',
  '75': 'K', '74': 'L', '73': 'M', '72': 'N', '71': 'O',
  '81': 'P', '82': 'Q', '83': 'R', '84': 'S', '85': 'T',
};

// Calibrated Parabolic Dental Arch: zero midline diastema + true Buccal-outward orientation
function computeArchPose(slotIndex: number, maxSlots: number, isLeft: boolean, radiusScale: number) {
  // Cumulative arc-length weights so wide molars get more space than slender incisors
  const slotAnglesAdult = [0, 0.095, 0.255, 0.425, 0.605, 0.795, 1.015, 1.255, 1.485];
  const slotAnglesPrimary = [0, 0.13, 0.36, 0.60, 0.88, 1.19];

  const table = maxSlots < 6 ? slotAnglesPrimary : slotAnglesAdult;
  const theta = table[Math.min(slotIndex, table.length - 1)] ?? (slotIndex - 0.5) * 0.2;

  const widthRadius = 2.85 * radiusScale;
  const depthRadius = 3.65 * radiusScale;

  const sideSign = isLeft ? 1 : -1; // Patient Left = +X, Patient Right = -X
  const x = sideSign * Math.sin(theta) * widthRadius;
  const z = Math.cos(theta) * depthRadius - 1.35 * radiusScale;

  // Outward normal vector on ellipse (x/a^2, z/b^2) so local +Z (Buccal/Labial) ALWAYS faces outward toward lips/cheeks
  const nx = x / (widthRadius * widthRadius);
  const nz = (z + 1.35 * radiusScale) / (depthRadius * depthRadius);
  const rotationY = Math.atan2(nx, nz);

  return { x, z, rotationY };
}


export function getTeethForAgeGroup(ageGroup: AgeGroup): ToothDescriptor[] {
  const result: ToothDescriptor[] = [];

  if (ageGroup === 'pediatric') {
    // 20 Primary teeth: Quadrants 5 (UR), 6 (UL), 7 (LL), 8 (LR)
    const quadrants = [
      { q: 5, arch: 'maxillary' as const, isLeft: false },
      { q: 6, arch: 'maxillary' as const, isLeft: true },
      { q: 7, arch: 'mandibular' as const, isLeft: true },
      { q: 8, arch: 'mandibular' as const, isLeft: false },
    ];

    for (const { q, arch, isLeft } of quadrants) {
      for (const slot of PRIMARY_SLOTS) {
        const fdi = `${q}${slot.index}`;
        const pose = computeArchPose(slot.index, 5.3, isLeft, 0.76);
        result.push({
          fdi,
          universal: FDI_TO_UNIVERSAL[fdi] ?? fdi,
          name: `${arch === 'maxillary' ? 'Upper' : 'Lower'} ${isLeft ? 'Left' : 'Right'} ${slot.label}`,
          arch,
          dentition: 'primary',
          category: slot.category,
          rootCount: arch === 'maxillary' ? slot.upperRoots : slot.lowerRoots,
          position: [pose.x, 0, pose.z],
          rotationY: pose.rotationY,
          scale: slot.scale,
        });
      }
    }
    return result;
  }

  if (ageGroup === 'mixed') {
    // Mixed Dentition (Age 6-12): Permanent Incisors (1-2) + Primary Canine & Molars (3-5) + Permanent 1st Molar (6)
    const quadrants = [
      { permQ: 1, primQ: 5, arch: 'maxillary' as const, isLeft: false },
      { permQ: 2, primQ: 6, arch: 'maxillary' as const, isLeft: true },
      { permQ: 3, primQ: 7, arch: 'mandibular' as const, isLeft: true },
      { permQ: 4, primQ: 8, arch: 'mandibular' as const, isLeft: false },
    ];

    for (const { permQ, primQ, arch, isLeft } of quadrants) {
      for (let idx = 1; idx <= 6; idx++) {
        const isPrimary = idx >= 3 && idx <= 5;
        const slot = isPrimary ? PRIMARY_SLOTS[idx - 1] : ADULT_SLOTS[idx - 1];
        const fdi = `${isPrimary ? primQ : permQ}${idx}`;
        const pose = computeArchPose(idx, 6.4, isLeft, 0.88);
        result.push({
          fdi,
          universal: FDI_TO_UNIVERSAL[fdi] ?? fdi,
          name: `${arch === 'maxillary' ? 'Upper' : 'Lower'} ${isLeft ? 'Left' : 'Right'} ${slot.label}`,
          arch,
          dentition: isPrimary ? 'primary' : 'permanent',
          category: slot.category,
          rootCount: arch === 'maxillary' ? slot.upperRoots : slot.lowerRoots,
          position: [pose.x, 0, pose.z],
          rotationY: pose.rotationY,
          scale: slot.scale,
        });
      }
    }
    return result;
  }

  // Adult: 32 Permanent teeth (Quadrants 1, 2, 3, 4)
  const quadrants = [
    { q: 1, arch: 'maxillary' as const, isLeft: false },
    { q: 2, arch: 'maxillary' as const, isLeft: true },
    { q: 3, arch: 'mandibular' as const, isLeft: true },
    { q: 4, arch: 'mandibular' as const, isLeft: false },
  ];

  for (const { q, arch, isLeft } of quadrants) {
    for (const slot of ADULT_SLOTS) {
      const fdi = `${q}${slot.index}`;
      const pose = computeArchPose(slot.index, 8.2, isLeft, 1.0);
      result.push({
        fdi,
        universal: FDI_TO_UNIVERSAL[fdi] ?? fdi,
        name: `${arch === 'maxillary' ? 'Upper' : 'Lower'} ${isLeft ? 'Left' : 'Right'} ${slot.label}`,
        arch,
        dentition: 'permanent',
        category: slot.category,
        rootCount: arch === 'maxillary' ? slot.upperRoots : slot.lowerRoots,
        position: [pose.x, 0, pose.z],
        rotationY: pose.rotationY,
        scale: slot.scale,
      });
    }
  }
  return result;
}

export function deriveBillingCodes(
  wholeStatus: WholeToothStatus,
  surfaces: Partial<Record<ToothSurface, SurfaceCondition>>,
  depth: ClinicalDepth,
  pulp: PulpState,
  abscess: boolean,
  category: ToothCategory
) {
  if (wholeStatus === 'missing') return { icd10: 'K08.109', cdt: 'D6010' };
  if (wholeStatus === 'implant') return { icd10: 'Z96.5', cdt: 'D6010' };
  if (wholeStatus === 'crown') return { icd10: 'K02.52', cdt: 'D2740' };

  const endoCdt = category === 'incisor' || category === 'canine' ? 'D3310' : category === 'premolar' ? 'D3320' : 'D3330';
  if (abscess) return { icd10: 'K04.7', cdt: endoCdt };
  if (pulp === 'pulpitis') return { icd10: 'K04.02', cdt: endoCdt };

  const fractureCount = Object.values(surfaces).filter((s) => s === 'fracture').length;
  if (fractureCount > 0) return { icd10: 'S02.5XXA', cdt: 'D2950' };

  const cariesCount = Object.values(surfaces).filter((s) => s === 'caries').length;
  if (cariesCount > 0) {
    const icd10 = depth === 'enamel' ? 'K02.51' : depth === 'dentin' ? 'K02.52' : 'K02.53';
    const isAnterior = category === 'incisor' || category === 'canine';
    const cdt = isAnterior
      ? cariesCount === 1 ? 'D2330' : cariesCount === 2 ? 'D2331' : 'D2332'
      : cariesCount === 1 ? 'D2391' : cariesCount === 2 ? 'D2392' : 'D2393';
    return { icd10, cdt };
  }

  return { icd10: 'Z01.20', cdt: 'D0120' };
}
