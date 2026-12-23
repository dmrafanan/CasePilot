export const interview = {
 injuredPerson: {label:'Who the inquiry is for', question:'Are you reaching out about your own injury or on behalf of someone else? If it’s for someone else, what is your relationship to them?'},
 parties: {label:'Other people or businesses involved', question:'Who else was involved? Share any names you know, including companies, property owners, or employers involved in the incident.'},
 representation: {label:'Legal representation', question:'Are you already working with a lawyer on this incident, or have you worked with one before?'},
 injuries: {label:'Injuries and symptom onset', question:'What injuries or symptoms followed the incident, and when did they start? You can say if an existing injury got worse.'},
 careDetails: {label:'Treatment timeline', question:'When and where was medical care first received? Is there any ongoing care or follow-up scheduled?'},
 impact: {label:'Work and daily life', question:'How has this affected your work or daily activities? If you know, include any missed work, medical bills, or other expenses.'},
 evidence: {label:'Witnesses and evidence', question:'Did anyone see what happened? Do you know of any photos, video, or an incident report, including who has it?'},
 coverage: {label:'Insurance and claims', question:'Has anyone reported the incident to insurance? If you know, share the insurer name and whether anyone has contacted you or made an offer.'},
 urgency: {label:'Paperwork and time concerns', question:'Have you received any court papers, forms to sign, or a letter listing a date you need to respond by? If so, what date does it give?'},
} as const;

export const interviewKeys = Object.keys(interview) as (keyof typeof interview)[];
export const interviewSkip = 'Prefer to discuss with staff';

export function callbackDialLink(phone: string) {
 const [number, extension] = phone.split(/\s*(?:ext\.?|x)\s*/i);
 const digits = number.replace(/[^\d+]/g, '');
 return `tel:${digits}${extension ? `;ext=${extension}` : ''}`;
}
