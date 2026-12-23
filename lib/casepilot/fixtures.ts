import {PDFDocument,StandardFonts,rgb} from 'pdf-lib';
export const demoLead={eventId:'ccia-demo-pedestrian-v1',source:'check_my_case',name:'Jordan Avery',email:'jordan.avery@example.test',phone:'225-555-0142',kind:'pedestrian',incident:'2026-10-14',description:'Fictional demonstration: a vehicle struck me while I was walking through a marked crosswalk. I visited urgent care for shoulder and neck pain and later attended physical therapy.',consent:true};
const pages=[[
 'FICTIONAL DEMO RECORD - NOT A REAL PATIENT','Patient: Jordan Avery','Encounter: 2026-10-14 | Demo Urgent Care | Neck and shoulder pain after reported collision.','Invoice: UC-1001 | 2026-10-14 | Demo Urgent Care | $1,250.00','Invoice: XR-1002 | 2026-10-14 | Demo Imaging | $480.00'
],[
 'FICTIONAL DEMO RECORD - NOT A REAL PATIENT','Patient: Jordan Avery','Encounter: 2026-10-21 | Demo Physical Therapy | Initial therapy evaluation; limited shoulder motion.','Invoice: PT-2001 | 2026-10-21 | Demo Physical Therapy | $875.00'
],[
 'FICTIONAL DEMO RECORD - NOT A REAL PATIENT','Patient: Jordan Avery','Encounter: 2026-10-28 | Demo Physical Therapy | Follow-up therapy; patient reports improvement.','Invoice: PT-2002 | 2026-10-28 | Demo Physical Therapy | $880.00'
],[
 'FICTIONAL DEMO RECORD - BILLING COPY','Patient: Jordan Avery','Invoice: XR-1002 | 2026-10-14 | Demo Imaging | $480.00','This is a duplicate billing copy. It must not increase the subtotal.'
]];
async function writeFixturePdf(title: string, content: string[][]) {
 const pdf = await PDFDocument.create();
 const font = await pdf.embedFont(StandardFonts.Helvetica);
 for (const lines of content) {
  const page = pdf.addPage([720, 792]);
  lines.forEach((line, i) => page.drawText(line, {x: 35, y: 740 - i * 30, size: 11, font, color: rgb(.1, .15, .2)}));
 }
 pdf.setTitle(title);
 pdf.setCreationDate(new Date('2026-01-01'));
 pdf.setModificationDate(new Date('2026-01-01'));
 return pdf.save();
}

export function fixturePdf(part: number) {
 return writeFixturePdf('CasePilot fictional demo ' + part, part === 1 ? pages.slice(0, 2) : pages.slice(2));
}

export function fixtureIncidentReport() {
 return writeFixturePdf('CasePilot fictional incident report', [[
  'FICTIONAL DEMO RECORD - NOT AN OFFICIAL INCIDENT REPORT',
  'Incident date: ' + demoLead.incident,
  'Reported parties: Jordan Avery (pedestrian); driver identity pending confirmation.',
  'Dispatch log: vehicle and pedestrian collision reported near a marked crosswalk.',
  'Witness note: a bystander reported seeing the pedestrian in the marked crosswalk.',
  'Follow-up: request signal timing, witness contact details, and any video.',
 ]]);
}

type CaseFilePage = {title:string;issuer:string;reference:string;sections:{label:string;lines:string[]}[]};

async function writeCaseFile(title:string,pages:CaseFilePage[]) {
 const pdf=await PDFDocument.create();
 const font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
 const navy=rgb(.09,.17,.28),ink=rgb(.12,.18,.25),muted=rgb(.27,.33,.39);
 for(const [index,info] of pages.entries()){
  const page=pdf.addPage([612,792]);
  page.drawRectangle({x:0,y:0,width:612,height:792,color:rgb(1,1,1)});
  const text=(value:string,x:number,y:number,size:number,weight=font,color=ink)=>{
   if(weight.widthOfTextAtSize(value,size)>612-x-44)throw new Error(`Sample PDF line exceeds the page width: ${value}`);
   page.drawText(value,{x,y,size,font:weight,color});
  };
  page.drawRectangle({x:0,y:669,width:612,height:123,color:navy});
  text(info.issuer,44,746,11,bold,rgb(.78,.87,.95));
  text(info.title,44,709,24,bold,rgb(1,1,1));
  text('FICTIONAL CASEPILOT DEMO',44,688,9,bold,rgb(.78,.87,.95));
  text(`Jordan Avery  /  ${info.reference}`,44,640,11,bold);
  let y=602;
  for(const section of info.sections){
   text(section.label,44,y,12,bold);
   page.drawLine({start:{x:44,y:y-8},end:{x:568,y:y-8},thickness:.6,color:rgb(.77,.81,.85)});
   y-=29;
   for(const line of section.lines){text(line,44,y,10);y-=19;}
   y-=21;
  }
  text(`Training sample only. All names, records and identifiers are fictional.  |  ${index+1} / ${pages.length}`,44,40,9,font,muted);
 }
 pdf.setTitle(title);
 pdf.setAuthor('CasePilot Demo');
 pdf.setCreationDate(new Date('2026-01-01'));
 pdf.setModificationDate(new Date('2026-01-01'));
 return pdf.save();
}

const medicalCasePages:CaseFilePage[]=[
 {title:'Urgent care visit summary',issuer:'DEMO URGENT CARE',reference:'Visit UC-1001 | 2026-10-14',sections:[
  {label:'Reason for visit',lines:[pages[0][2],'Patient reports being struck in a marked crosswalk earlier that day.']},
  {label:'Assessment and follow-up',lines:['Neck and shoulder pain documented at the visit.','Shoulder imaging was ordered. The imaging report is not included here.','Follow-up was advised if symptoms persisted.']},
  {label:'Charges on file',lines:[pages[0][3],pages[0][4]]},
 ]},
 {title:'Physical therapy evaluation',issuer:'DEMO PHYSICAL THERAPY',reference:'Visit PT-2001 | 2026-10-21',sections:[
  {label:'Initial evaluation',lines:[pages[1][2],'Patient reports difficulty reaching overhead and lifting groceries.']},
  {label:'Treatment plan',lines:['The therapist documented a home exercise plan and a follow-up visit.','Pre-incident shoulder function is based on the patient account.']},
  {label:'Charges on file',lines:[pages[1][3]]},
 ]},
 {title:'Physical therapy progress note',issuer:'DEMO PHYSICAL THERAPY',reference:'Visit PT-2002 | 2026-10-28',sections:[
  {label:'Follow-up visit',lines:[pages[2][2],'The patient still reports discomfort during overhead reaching.']},
  {label:'Next visit',lines:['Continue the documented home program and reassess functional progress.']},
  {label:'Charges on file',lines:[pages[2][3]]},
 ]},
 {title:'Imaging billing statement',issuer:'DEMO IMAGING',reference:'Billing copy XR-1002 | 2026-10-14',sections:[
  {label:'Statement detail',lines:[pages[3][2],'Service: shoulder radiography. Original billed charge: $480.00.']},
  {label:'Reconciliation note',lines:['This copy refers to the same XR-1002 charge listed in the urgent care packet.','This statement contains no payment history or imaging interpretation.']},
 ]},
];

export const caseMedicalFiles=[
 {name:'Fictional urgent care and PT evaluation.pdf',create:()=>writeCaseFile('Urgent care and PT evaluation',medicalCasePages.slice(0,2))},
 {name:'Fictional PT progress and imaging statement.pdf',create:()=>writeCaseFile('PT progress and imaging statement',medicalCasePages.slice(2))},
];

export const caseInsuranceFiles=[
 {name:'Fictional insurance claim acknowledgment.pdf',create:()=>writeCaseFile('Insurance claim acknowledgment',[{
  title:'Claim acknowledgment',issuer:'DEMO MOTOR INSURANCE / CLAIMS',reference:'Claim DEMO-CLM-261014 | 2026-10-16',sections:[
   {label:'Loss details',lines:['Reported loss date: 2026-10-14.','Claimant: Jordan Avery. Reported loss: vehicle-pedestrian collision.']},
   {label:'Claim status',lines:['The carrier has opened a file and is reviewing the reported loss.','Coverage and liability remain under review. No payment has been authorized.']},
   {label:'Documents requested',lines:['Please provide the incident report, witness details and itemized medical bills.','Reference DEMO-CLM-261014 on correspondence about this claim.']},
  ],
 }])},
 {name:'Fictional auto policy declarations.pdf',create:()=>writeCaseFile('Auto policy declarations',[{
  title:'Auto policy declarations',issuer:'DEMO MOTOR INSURANCE / POLICY SERVICES',reference:'Policy DEMO-AUTO-042 | 2026-07-01 to 2027-01-01',sections:[
   {label:'Policy information',lines:['Named insured: Casey Morgan. Listed vehicle: 2021 sedan.','Policy term: 2026-07-01 through 2027-01-01.']},
   {label:'Listed liability limits',lines:['Bodily injury: $100,000 per person / $300,000 per accident.','Property damage: $50,000 per accident.']},
   {label:'Claim file note',lines:['The policy was supplied for comparison with claim DEMO-CLM-261014.','The carrier is still confirming the driver and vehicle involved in the loss.','The complete policy, endorsements and any coverage confirmation are outstanding.']},
  ],
 }])},
];
