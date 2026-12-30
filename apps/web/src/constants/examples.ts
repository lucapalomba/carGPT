export interface ExampleScenario {
  id: string;
  icon: 'family' | 'city' | 'outdoor';
  title: string;
  description: string;
  mobileDescription: string;
  prompt: string;
}

export const EXAMPLES: ExampleScenario[] = [
  {
    id: 'family',
    icon: 'family',
    title: 'Reliable family car',
    description:
      '2 adults and 2 kids, boot for at least 3 suitcases, 50 km a day, budget €25,000–35,000.',
    mobileDescription: '4 comfortable seats, boot for 3 suitcases, 50 km/day, budget €25,000–35,000.',
    prompt:
      'Looking for a reliable family car with:\n- Space for 2 adults and 2 kids\n- Large trunk (3 suitcases minimum)\n- Good safety ratings\n- Economical for daily 50km commute\n- Budget: €25,000-35,000',
  },
  {
    id: 'city',
    icon: 'city',
    title: 'Nimble city compact',
    description:
      'Easy to park, hybrid with low traffic fuel consumption, budget under €20,000.',
    mobileDescription: 'Easy to park, hybrid, low fuel consumption, under €20,000.',
    prompt:
      'Need a compact car for city driving:\n- Easy to park\n- Low fuel consumption\n- Nimble in traffic\n- Budget-friendly (under €20k)\n- Hybrid preferred',
  },
  {
    id: 'outdoor',
    icon: 'outdoor',
    title: 'Rugged adventure SUV',
    description:
      '4x4 traction, good ground clearance for dirt roads and snow, budget up to €40,000.',
    mobileDescription: '4x4 traction, dirt roads and snow, budget up to €40,000.',
    prompt:
      'Looking for a robust SUV for outdoor adventures:\n- 4x4 capability\n- Good ground clearance\n- Reliable in tough conditions\n- Can handle dirt roads and snow\n- Budget: up to €40,000',
  },
];
