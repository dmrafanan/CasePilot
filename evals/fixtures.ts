import { PDFDocument, StandardFonts } from 'pdf-lib';
import { demoLead } from '../lib/casepilot/fixtures';

export const dataset = 'casepilot-fictional-v1';
export const narrative = 'I was rear-ended at a red light. My shoulder started hurting afterward. I have a dashcam clip. I have not received a diagnosis.';
export const fictionalLead = {
 ...demoLead, kind: 'car', description: narrative,
 name: 'Alex Example', email: 'alex-eval@example.test', incident: '2026-01-14',
};

export async function makePdf(pages: string[][]) {
 const pdf = await PDFDocument.create();
 const font = await pdf.embedFont(StandardFonts.Helvetica);
 for (const lines of pages) {
  const page = pdf.addPage();
  lines.forEach((line, index) => page.drawText(line, { font, size: 11, x: 32, y: 760 - index * 25 }));
 }
 return (await pdf.save()).slice().buffer;
}

export async function makeImageOnlyPdf() {
 const pdf = await PDFDocument.create();
 const image = await pdf.embedPng('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aOb0AAAAASUVORK5CYII=');
 pdf.addPage().drawImage(image, { x: 40, y: 600, width: 200, height: 120 });
 return (await pdf.save()).slice().buffer;
}

export const records = {
 urgent: [
  'Encounter: 2026-01-14 | Sample Urgent Care | Right shoulder pain; imaging ordered.',
  'Invoice: UC-71 | 2026-01-14 | Sample Urgent Care | $1,100.00',
 ],
 imaging: [
  'Encounter: 2026-01-16 | Sample Imaging | X-rays performed; diagnosis pending.',
  'Invoice: XR-09 | 2026-01-16 | Sample Imaging | $240.50',
 ],
 rehab: [
  'Encounter: 2026-01-22 | Sample Therapy | Initial rehab evaluation; limited motion.',
  'Invoice: PT-43 | 2026-01-22 | Sample Therapy | $85.75',
 ],
 incident: ['A witness reported that the blue van struck the rear bumper near a red light.'],
 coverage: ['Adjuster acknowledgment received. Coverage and policy limits remain unconfirmed.'],
} as const;

export const retrieval = [
 { id: 'shoulder', query: 'right shoulder pain', relevant: ['medical:p1'] },
 { id: 'rehab', query: 'initial rehab limited motion', relevant: ['medical:p3'] },
 { id: 'chronology', query: 'encounter Sample', relevant: ['medical:p1', 'medical:p2', 'medical:p3'] },
 { id: 'coverage', query: 'policy limits', relevant: ['coverage:p1'] },
 { id: 'witness', query: 'blue van struck bumper', relevant: ['incident:p1'] },
 { id: 'synonyms', query: 'physiotherapy rehabilitation', relevant: ['medical:p3'] },
 { id: 'out-of-domain', query: 'quantum cryptography', relevant: [] },
 { id: 'diagnosis-pending', query: 'confirmed fracture diagnosis', relevant: ['medical:p2'] },
] as const;

export const legalQueries = [
 { id: 'anderson', input: { query: 'summary judgment genuine issue evidence', jurisdiction: 'federal', type: 'case' }, expected: ['us-anderson-1986'] },
 { id: 'pedestrian', input: { query: 'driver due care pedestrians roadway', jurisdiction: 'louisiana', type: 'statute' }, expected: ['la-rs32-214'] },
 { id: 'historical', input: { query: 'comparative fault fifty-one percent', jurisdiction: 'louisiana', type: 'statute', incidentDate: '2025-10-14' }, forbidden: 'la-cc2323' },
 { id: 'future-opinion', input: { query: 'negligence duty risk', jurisdiction: 'louisiana', type: 'case', asOf: '2000-01-01' }, forbidden: 'la-farrell-2023' },
 { id: 'unsupported', input: { query: 'maritime vessel salvage', jurisdiction: 'louisiana' }, expected: [] },
] as const;

export const medicalGold = {
 events: [
  ['2026-01-14', 'Sample Urgent Care', 'medical:p1'],
  ['2026-01-16', 'Sample Imaging', 'medical:p2'],
  ['2026-01-22', 'Sample Therapy', 'medical:p3'],
 ],
 bills: [
  ['UC-71', '2026-01-14', 'Sample Urgent Care', 110000, 'medical:p1'],
  ['XR-09', '2026-01-16', 'Sample Imaging', 24050, 'medical:p2'],
  ['PT-43', '2026-01-22', 'Sample Therapy', 8575, 'medical:p3'],
 ],
};
