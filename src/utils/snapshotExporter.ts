import type { AgeGroup, ToothClinicalState, ToothDescriptor } from '../types/dental';

export async function buildAnnotatedClaimPng(params: {
  rawWebglDataUrl: string;
  clinicianId: string;
  ageGroup: AgeGroup;
  tooth: ToothDescriptor;
  finding: ToothClinicalState;
  codes: { icd10: string; cdt: string };
  recordedAt: string;
}): Promise<string> {
  const { rawWebglDataUrl, clinicianId, ageGroup, tooth, finding, codes, recordedAt } = params;

  const img = new Image();
  img.src = rawWebglDataUrl;
  await new Promise((resolve) => (img.onload = resolve));

  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 640;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0b1120';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  // Top Insurance Banner
  ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
  ctx.fillRect(0, 0, canvas.width, 82);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 18px system-ui, sans-serif';
  ctx.fillText(
    `CLINICAL 3D ODONTOGRAM CLAIM — TOOTH #${tooth.fdi} (FDI) / #${tooth.universal} (${tooth.name})`,
    20,
    30
  );

  const surfSummary =
    Object.entries(finding.surfaces)
      .map(([k, v]) => `${k}:${v}`)
      .join(', ') || 'Intact';

  ctx.font = '13px system-ui, sans-serif';
  ctx.fillStyle = '#38bdf8';
  ctx.fillText(
    `Dentition: ${ageGroup.toUpperCase()} | Status: ${finding.wholeStatus.toUpperCase()} | Surfaces: [${surfSummary}] | Depth: ${finding.deepestLayer.toUpperCase()} | Pulp: ${finding.pulpStatus.toUpperCase()} | ICD-10: ${codes.icd10} | CDT: ${codes.cdt}`,
    20,
    58
  );

  // Bottom PDPL Audit Bar
  ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
  ctx.fillRect(0, canvas.height - 38, canvas.width, 38);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '12px monospace';
  ctx.fillText(
    `Clinician: ${clinicianId} | Necessity: ${finding.clinicalNecessity.toUpperCase()} | Perio Pocket: ${finding.periodontalPocketMm}mm | ${recordedAt}`,
    20,
    canvas.height - 14
  );

  return canvas.toDataURL('image/png');
}
