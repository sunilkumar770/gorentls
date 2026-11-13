export const CATEGORIES = [
  { value: 'cars', label: 'Cars & SUVs', icon: 'car' },
  { value: 'bikes', label: 'Bikes & Scooters', icon: 'bike' },
  { value: 'vans', label: 'Travel Vans', icon: 'truck' },
  { value: 'tempo_travellers', label: 'Tempo Travellers', icon: 'bus' },
  { value: 'mini_buses', label: 'Mini Buses', icon: 'bus' },
  { value: 'buses', label: 'Tourist Coaches', icon: 'bus' },
] as const;

export type CategoryValue = (typeof CATEGORIES)[number]['value'];

export const VEHICLE_SUBTYPES: Record<CategoryValue, readonly string[]> = {
  cars: ['Hatchback', 'Sedan', 'Compact SUV', 'Full SUV', 'MUV / Innova', 'Luxury Sedan'],
  bikes: ['Scooter', 'Commuter', 'Touring Motorcycle', 'Cruiser', 'Superbike'],
  vans: ['Family Travel Van', 'Executive Van', 'Tata Winger 9-Seater', 'Custom Camper Van'],
  tempo_travellers: ['12-Seater Standard', '12-Seater Maharaja', '17-Seater Luxury', '20-Seater Executive', '26-Seater Tourer'],
  mini_buses: ['27-Seater Mini Coach', '32-Seater Tourist Minibus', '35-Seater Executive Coach'],
  buses: ['36-Seater Luxury Coach', '45-Seater AC Bus', '52-Seater Tourist Sleeper', 'Volvo Multi-Axle AC Coach'],
} as const;

export const SEATING_OPTIONS = [
  { label: 'Any Capacity', value: '' },
  { label: '1–2 Seats (Bikes)', value: '1' },
  { label: '4–8 Seats (Cars & SUVs)', value: '4' },
  { label: '9–11 Seats (Vans)', value: '9' },
  { label: '12–26 Seats (Tempo Travellers)', value: '12' },
  { label: '27–35 Seats (Mini Buses)', value: '27' },
  { label: '36–55 Seats (Tourist Coaches)', value: '36' },
] as const;

export const DRIVER_FILTER_OPTIONS = [
  { label: 'All Driver Options', value: '' },
  { label: 'Self Drive', value: 'self_drive' },
  { label: 'With Commercial Chauffeur', value: 'with_driver' },
] as const;

export const STORE_TYPES = [
  { value: 'TRAVEL_AGENCY', label: 'Travel Agency & Tour Operator' },
  { value: 'FLEET_OPERATOR', label: 'Commercial Fleet Operator' },
  { value: 'TOURIST_BUS_OPERATOR', label: 'Tourist Bus & Coach Operator' },
  { value: 'BIKE_RENTALS', label: 'Self-Drive Bike Rental Agency' },
] as const;

export const PERMIT_TYPES = [
  { value: 'ALL_INDIA_TOURIST_PERMIT', label: 'All India Tourist Permit (AITP)' },
  { value: 'STATE_PERMIT', label: 'State Contract Carriage Permit' },
  { value: 'RENT_A_CAB', label: 'Rent-A-Cab Scheme License' },
  { value: 'RENT_A_MOTORCYCLE', label: 'Rent-A-Motorcycle Scheme License' },
  { value: 'CONTRACT_CARRIAGE', label: 'Contract Carriage Permit' },
  { value: 'STAGE_CARRIAGE', label: 'Stage Carriage Permit' },
  { value: 'NOT_APPLICABLE', label: 'Not Applicable' },
] as const;

export const CITIES = [
  'Hyderabad',
  'Bengaluru',
  'Goa',
  'Mumbai',
  'Delhi',
  'Chennai',
  'Pune',
  'Kochi',
  'Jaipur',
] as const;

export const SERVICE_FEE_PERCENTAGE = 0.05; // 5%
