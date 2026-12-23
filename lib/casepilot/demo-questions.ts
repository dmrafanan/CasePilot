export const bicycleAccount = 'A cyclist hit me while I was walking in a marked crosswalk in Baton Rouge.';
export const bicycleQuestion = 'What if I got hit by a bicycle in a Louisiana crosswalk? Which pedestrian and cyclist laws should staff check?';

export const demoResearchQuestions = [
 {label:'Hit by a bicycle',question:bicycleQuestion},
 {label:'Comparative fault',question:'How does Louisiana comparative fault affect recovery when more than one person shares fault?'},
 {label:'Delivery truck crash',question:'What does Louisiana law say about employer liability when an employee causes damage during work?'},
] as const;

export const demoIntakePreview = [
 {role:'assistant',text:'Tell me what happened in your own words.'},
 {role:'user',text:bicycleAccount},
 {role:'assistant',text:'Do you remember whether there was a working traffic signal? Was anyone nearby who saw the collision?'},
 {role:'user',text:'I’m unsure about the signal. A bystander gave me their number, and I took photos of the crossing.'},
 {role:'assistant',text:'Staff can follow up about the signal and witness. Did you get medical care, and do you have any visit records?'},
] as const;
