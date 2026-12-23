export const incidentQuestion = 'What kind of incident brings you here?';

export const incidentLabels = {
  car: 'Car accident',
  truck: 'Truck accident',
  rideshare: 'Rideshare accident',
  motorcycle: 'Motorcycle accident',
  pedestrian: 'Pedestrian injury',
  wrongful_death: 'Loss of a loved one',
  other: 'Something else',
} satisfies Record<(typeof import('./base').kinds)[number], string>;
