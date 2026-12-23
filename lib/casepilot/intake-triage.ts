export const intakeGrades = {
 promising: {
  label: 'Promising',
  action: 'Prioritize staff review and verify the reported evidence.',
  explanation: 'The client confirmed the intake details and reported an injury, medical care, and evidence or a witness that could support their account.',
 },
 concerns: {
  label: 'Concerns to review',
  action: 'Verify the reported concern before deciding how to proceed.',
  explanation: 'The confirmed intake includes a reported concern that staff should check before proceeding.',
 },
 follow_up: {
  label: 'Needs human follow-up',
  action: 'Ask about the open items and update the intake after speaking with the client.',
  explanation: 'The intake still has missing, unclear, or unconfirmed details. The follow-up items below show what the rating depends on.',
 },
} as const;

type Grade = keyof typeof intakeGrades;
type Reason = {label: string; answer?: string};
export type IntakeTriage = {grade: Grade; reasons: Reason[]; openItems: string[]};

const unclear = /^(?:(?:i am |i['’]m )?(?:unsure|not sure)\b|(?:i )?(?:do not|don['’]t) know\b|prefer to discuss\b|(?:unknown|n\/?a|skip)[.!?]*$)/i;
const noInjury = /^(?:none|no (?:injur(?:y|ies)|symptoms)(?: (?:or|and) (?:injur(?:y|ies)|symptoms))?|i (?:was not|wasn['’]t) injured)[.!]?$/i;
const noImpact = /^(?:none|no impact|no missed work or expenses)[.!]?$/i;
const represented = /^(?:yes[, .]+)?i (?:already )?(?:have|am working with) (?:a |an |my )?(?:lawyer|attorney)(?: (?:for|on) (?:this|the) (?:case|incident|claim|accident))?[.!]?$/i;
const clinicianVisit = /^(?:yes[, .]+)?(?:i |they |the injured person )?(?:(?:already )?(?:received|started) (?:medical care|treatment|physical therapy)\b|(?:went to|visited|was seen at) (?:the |a |an )?(?:er\b|emergency room\b|clinic\b|hospital\b|urgent care\b)|(?:saw|was seen by) (?:a |my |the )?(?:doctor\b|physician\b|physical therapist\b))/i;
const evidenceOnHand = /^(?:(?:yes[, .]+)?(?:i|we) (?:have|saved|took|recorded|obtained) (?:a |the |some |my |our )?(?:photo(?:s|graphs?)?\b|videos?\b|(?:dashcam|camera|security) (?:video|footage)\b|(?:police|incident) report\b|witness (?:statement|contact)\b)|(?:a |the |my )?witness (?:saw|recorded)\b)/i;
const qualification = /\b(?:if|maybe|might|may have|possibly|could have|thought|unsure|not sure|no longer|don['’]t|didn['’]t|do not|did not|never|but|unrelated)\b/i;
const noCare = /^(?:no[.!]?$|no (?:medical care|treatment)\b|none\b|not yet\b)/i;

/** Staff triage uses client-reported answers. It never changes an intake decision. */
export function gradeIntake(fields: Record<string, unknown> = {}, confirmed = false): IntakeTriage {
 const answer = (key: string) => {
  const value = fields[key];
  return typeof value === 'string' && value.trim() && !unclear.test(value.trim()) ? value.trim() : '';
 };
 const openItems = [
  ['description', 'What happened'], ['incident', 'Incident date'], ['location', 'Incident location'],
 ].flatMap(([key, label]) => answer(key) ? [] : [label]);
 if (!answer('kind') || answer('kind') === 'other') openItems.push('Type of matter');

 const representation = answer('representation');
 const injuries = answer('injuries');
 const impact = answer('impact');
 const evidence = answer('evidence');
 const careAnswers = [answer('careDetails'), answer('treatment')];
 const care = !careAnswers.some(value => noCare.test(value)) && careAnswers.find(value => clinicianVisit.test(value) && !qualification.test(value));
 const support = evidenceOnHand.test(evidence) && !qualification.test(evidence);
 const coreComplete = openItems.length === 0;
 if (!injuries || /^(?:yes|no)[.!]?$/i.test(injuries)) openItems.push('Injuries and symptom onset');
 if (!representation || /^yes[.!]?$/i.test(representation) || qualification.test(representation)) openItems.push('Current or prior legal representation');
 if (!confirmed) openItems.push('Client confirmation of the intake details');

 const concerns: Reason[] = [];
 if (represented.test(representation)) {
  concerns.push({label: 'Client reports they already have a lawyer', answer: representation});
 }
 if (noInjury.test(injuries) && noImpact.test(impact)) {
  concerns.push({label: 'Client reports no injury or impact', answer: `${injuries} / ${impact}`});
 }
 if (confirmed && coreComplete && concerns.length) return {grade: 'concerns', reasons: concerns, openItems};

 if (noInjury.test(injuries) || qualification.test(injuries)) openItems.push('Clarify the injury and its impact');
 if (confirmed && openItems.length === 0 && care && support) {
  return {grade: 'promising', reasons: [
   {label: 'Reported injuries', answer: injuries},
   {label: 'Reported medical care', answer: care},
   {label: 'Reported evidence or witness', answer: evidence},
  ], openItems};
 }
 if (!care && !noInjury.test(injuries)) openItems.push('Treatment received or planned');
 if (!support) openItems.push('Evidence or witnesses that could corroborate the account');
 return {grade: 'follow_up', reasons: concerns, openItems};
}
