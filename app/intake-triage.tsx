import {Phone} from 'lucide-react';
import {callbackDialLink} from '../lib/casepilot/intake-interview';
import {intakeGrades, type IntakeTriage} from '../lib/casepilot/intake-triage';

export function IntakeGrade({grade}: {grade: IntakeTriage['grade']}) {
 return <span className={`intake-grade intake-grade-${grade}`}>{intakeGrades[grade].label}</span>;
}

export default function IntakeTriageSummary({triage, phone, callbackRequested}: {
 triage: IntakeTriage;
 phone?: string | null;
 callbackRequested?: boolean;
}) {
 const {action, explanation} = intakeGrades[triage.grade];
 return <section className="card intake-triage" aria-label="Staff intake grade">
  <div className="section-title"><h3>Intake grade</h3><IntakeGrade grade={triage.grade}/></div>
  <p>{action}</p>
  <p className="muted tiny">Based on client-reported details. Staff decide how to proceed.</p>
  <h4>Why this rating?</h4>
  <p>{explanation}</p>
  {triage.reasons.length > 0 && <dl>{triage.reasons.map(reason => <div key={reason.label}>
   <dt>{reason.label}</dt><dd>{reason.answer}</dd>
  </div>)}</dl>}
  {triage.openItems.length > 0 && <><h4>What to clarify</h4><ul>{triage.openItems.map(item => <li key={item}>{item}</li>)}</ul></>}
  {phone ? <div className="intake-triage-contact">
   <p>{callbackRequested ? 'Client requested a callback.' : 'Client gave permission to follow up.'}</p>
   <a className="secondary small" href={callbackDialLink(phone)}><Phone size={14}/> Call {phone}</a>
  </div> : phone === null && triage.grade === 'follow_up' && <p className="muted tiny">Permission to call is pending.</p>}
 </section>;
}
