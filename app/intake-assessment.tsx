import {ClipboardCheck} from 'lucide-react';
import {intakeAssessment} from '../lib/casepilot/intake-assessment';
import type {TraceCitation} from '../lib/casepilot/traceability';

const statusCopy = {
  strong: {label: 'Strong indicators', action: 'Prioritize attorney review'},
  review: {label: 'Evidence available', action: 'Review the records and follow up on gaps'},
  gather: {label: 'More information needed', action: 'Follow up for incident and treatment records'},
};

type Assessment = ReturnType<typeof intakeAssessment>;

export default function IntakeAssessment({
  assessment, matterUrl, onMedical, onCitation,
}: {
  assessment: Assessment;
  matterUrl: string;
  onMedical: () => void;
  onCitation: (citation: TraceCitation) => void;
}) {
  const {status, explanation, incidentFiles, medicalFiles, coverageFiles, sameDayCare, hasMedicalRecords, hasRecordedDeadlines} = assessment;
  const copy = statusCopy[status];
  const attachments = (files: Assessment['incidentFiles']) => (
    <ul className="assessment-sources">
      {files.map(file => <li key={file.id}>
        <a className="citation" href={`${matterUrl}/tasks/${file.taskId}/attachments/${file.id}`}>{file.name}</a>
      </li>)}
    </ul>
  );

  return (
    <section className="card intake-assessment" aria-labelledby="intake-assessment-title">
      <div className="section-title">
        <ClipboardCheck size={18} aria-hidden="true" />
        <h3 id="intake-assessment-title">Intake assessment</h3>
        <span className={`assessment-status assessment-status-${status}`}>{copy.label}</span>
      </div>
      <p className="assessment-action">{copy.action}</p>
      <p className="body-copy">Based on the records in this workspace. Counsel decides whether to pursue the matter.</p>
      <h4>Why this rating?</h4>
      <p className="body-copy">{explanation}</p>
      <dl className="assessment-factors">
        <div>
          <dt>Incident and fault</dt>
          <dd>
            <p>{incidentFiles.length ? 'A file is in the Incident report folder. Review its contents and compare it with the client’s account.' : 'The client’s description is on file. Request the incident report or other corroborating evidence.'}</p>
            {incidentFiles.length > 0 && attachments(incidentFiles)}
            <a className="citation" href="#intake-client-account">Read the client’s account</a>
          </dd>
        </div>
        <div>
          <dt>Injury and treatment</dt>
          <dd>
            {sameDayCare ? <>
              <p>A reviewed medical record contains an encounter on the reported incident date. Confirm how the visit relates to the incident.</p>
              <button type="button" className="citation" onClick={() => onCitation(sameDayCare.citation)}>View source · page {sameDayCare.page}</button>
            </> : <>
              <p>{hasMedicalRecords ? 'Medical files are available. Check the treatment dates and review the original records.' : 'No medical records are on file. Ask about treatment and request the relevant records.'}</p>
              {medicalFiles.length > 0 && attachments(medicalFiles)}
              {(hasMedicalRecords && medicalFiles.length === 0) && <button type="button" className="citation" onClick={onMedical}>Open Medical records folder</button>}
            </>}
          </dd>
        </div>
        <div>
          <dt>Insurance coverage</dt>
          <dd>
            <p>{coverageFiles.length ? 'Insurance files are on hand. Confirm which coverage applies.' : 'Coverage still needs confirmation. Request policy or claim details.'}</p>
            {coverageFiles.length > 0 && attachments(coverageFiles)}
          </dd>
        </div>
        <div>
          <dt>Filing deadlines</dt>
          <dd>
            <p>{hasRecordedDeadlines ? 'The team has recorded legal deadlines. Ask counsel to confirm which dates apply to filing.' : 'Ask counsel to verify and record any applicable filing deadlines.'}</p>
            <a className="citation" href="#matter-legal-deadlines">Open deadline tracker</a>
          </dd>
        </div>
      </dl>
    </section>
  );
}
