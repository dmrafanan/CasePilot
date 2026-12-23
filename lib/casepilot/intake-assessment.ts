import type {TraceCitation} from './traceability';

export const intakeEvidenceTitles = {
  incident: 'Incident report',
  medical: 'Medical records and itemized bills',
  coverage: 'Insurance and claim information',
} as const;

type AssessmentItem = {id: string; kind: string; status: string; body: Record<string, unknown>};

export function intakeAssessment(incidentDate: string, items: AssessmentItem[]) {
  const tasks = items.filter(item => item.kind === 'task');
  const files = (title: string) => {
    const task = tasks.find(item => item.body.title === title);
    if (!task || task.status === 'not_applicable') return [];
    return items.flatMap(item =>
      item.kind === 'evidence_attachment' && item.status === 'stored' &&
      item.body.taskId === task.id && typeof item.body.name === 'string'
        ? [{id: item.id, taskId: task.id, name: item.body.name}]
        : [],
    );
  };
  const incidentFiles = files(intakeEvidenceTitles.incident);
  const medicalFiles = files(intakeEvidenceTitles.medical);
  const coverageFiles = files(intakeEvidenceTitles.coverage);
  const reviewedDocuments = new Set(items.filter(item => item.kind === 'document' && item.status === 'reviewed').map(item => item.id));
  const pages = new Map(items.filter(item => item.kind === 'page').map(item => [item.id, item.body]));
  let sameDayCare: {citation: TraceCitation; page: number} | undefined;
  for (const item of items) {
    if (item.kind !== 'event' || item.body.date !== incidentDate) continue;
    const citation = item.body.citation as Partial<TraceCitation> | undefined;
    if (typeof citation?.sourceId !== 'string' || typeof citation.quote !== 'string' || !citation.quote.includes(incidentDate)) continue;
    const page = pages.get(citation.sourceId);
    if (typeof page?.documentId !== 'string' || !reviewedDocuments.has(page.documentId) ||
        typeof page.page !== 'number' || typeof page.text !== 'string' || !page.text.includes(citation.quote)) continue;
    sameDayCare = {citation: {sourceId: citation.sourceId, quote: citation.quote}, page: page.page};
    break;
  }
  const hasMedicalRecords = items.some(item => item.kind === 'document') || medicalFiles.length > 0;
  const hasIncidentReport = incidentFiles.length > 0;
  const status: 'strong' | 'review' | 'gather' =
    hasIncidentReport && sameDayCare ? 'strong' :
    hasIncidentReport || hasMedicalRecords ? 'review' : 'gather';
  const explanation = status === 'strong'
    ? 'The Incident report folder has an attachment, and a reviewed medical record documents an encounter on the reported incident date.'
    : status === 'gather'
      ? 'The workspace is missing an incident-report attachment and medical records.'
      : [
          hasIncidentReport ? 'An incident-report attachment is available.' : 'The incident-report attachment is still missing.',
          sameDayCare ? 'A reviewed medical record documents care on the reported incident date.'
            : hasMedicalRecords ? 'Medical records are available. A cited encounter in a reviewed record on the reported incident date is still needed.'
            : 'Medical records are still missing.',
        ].join(' ');
  const hasRecordedDeadlines = items.some(item => item.kind === 'deadline' && typeof item.body.verifiedAt === 'string');
  return {status, explanation, incidentFiles, medicalFiles, coverageFiles, sameDayCare, hasMedicalRecords, hasRecordedDeadlines};
}
