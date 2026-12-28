export type AgeGroup = 'pediatric' | 'mixed' | 'adult';
export type ToothCategory = 'incisor' | 'canine' | 'premolar' | 'molar';
export type ToothSurface = 'M' | 'O' | 'D' | 'B' | 'L';
export type SurfaceCondition = 'caries' | 'restoration' | 'fracture';
export type PulpState = 'normal' | 'pulpitis' | 'root_canal';
export type ClinicalDepth = 'enamel' | 'dentin' | 'pulp';
export type WholeToothStatus = 'present' | 'missing' | 'crown' | 'implant';
export type NecessityType = 'therapeutic' | 'trauma' | 'cosmetic';

export interface AnatomyVisibility {
  enamel: boolean;
  dentin: boolean;
  pulp: boolean;
  gingiva: boolean;
  alveolarBone: boolean;
  xrayMode: boolean;
}

export interface ToothDescriptor {
  fdi: string;
  universal: string;
  name: string;
  arch: 'maxillary' | 'mandibular';
  dentition: 'permanent' | 'primary';
  category: ToothCategory;
  rootCount: 1 | 2 | 3;
  // U-arch placement coordinates
  position: [number, number, number];
  rotationY: number;
  scale: number;
}

export interface ToothClinicalState {
  wholeStatus: WholeToothStatus;
  surfaces: Partial<Record<ToothSurface, SurfaceCondition>>;
  deepestLayer: ClinicalDepth;
  pulpStatus: PulpState;
  periapicalAbscess: {
    present: boolean;
    diameterMm: number;
  };
  periodontalPocketMm: number;
  clinicalNecessity: NecessityType;
}

export type FullMouthChartState = Record<string, ToothClinicalState>;

export interface ClaimOutputPayload {
  schemaVersion: string;
  audit: {
    clinicianId: string;
    recordedAt: string;
    patientAgeGroup: AgeGroup;
  };
  selectedTooth: {
    fdi: string;
    universal: string;
    name: string;
    dentition: 'permanent' | 'primary';
  };
  toothFinding: ToothClinicalState;
  fullMouthSummary: {
    affectedTeethCount: number;
    missingTeethFDI: string[];
    activeFindingsByTooth: FullMouthChartState;
  };
  suggestedCodes: {
    icd10: string;
    cdt: string;
  };
  evidenceSnapshotPng: string;
}
