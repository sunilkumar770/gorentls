export const CATEGORIES = [
  { value: 'cars',    label: 'Cars',             icon: 'car' },
  { value: 'bikes',   label: 'Bikes',            icon: 'bike' },
  { value: 'cameras', label: 'Cameras',          icon: 'camera' },
  { value: 'events',  label: 'Parties & Events', icon: 'party-popper' },
] as const;

export type CategoryValue = (typeof CATEGORIES)[number]['value'];


export const CITIES = [
  'Hyderabad', 'Bengaluru', 'Mumbai', 'Delhi',
  'Chennai', 'Pune', 'Kolkata', 'Ahmedabad',
] as const;

export const SERVICE_FEE_PERCENTAGE = 0.05; // 5%
