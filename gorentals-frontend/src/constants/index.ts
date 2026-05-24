export const CATEGORIES = [
  { value: 'cars',    label: 'Cars',             icon: '🚗' },
  { value: 'bikes',   label: 'Bikes',            icon: '🚲' },
  { value: 'cameras', label: 'Cameras',          icon: '📷' },
  { value: 'events',  label: 'Parties & Events', icon: '🎉' },
] as const;

export type CategoryValue = (typeof CATEGORIES)[number]['value'];


export const CITIES = [
  'Hyderabad', 'Bengaluru', 'Mumbai', 'Delhi',
  'Chennai', 'Pune', 'Kolkata', 'Ahmedabad',
] as const;

export const SERVICE_FEE_PERCENTAGE = 0.10; // 10%
