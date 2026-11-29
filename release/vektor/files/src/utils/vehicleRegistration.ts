import type { Vehicle } from '../types/fleet';

type Registration = Pick<Vehicle, 'licensePlate' | 'vin'>;

/** Blank spreadsheet cells do not erase a registration already on file. */
export function vehicleRegistration(input: Registration, previous?: Registration): Registration {
  return {
    licensePlate: input.licensePlate.trim() || previous?.licensePlate || '',
    vin: input.vin.trim() || previous?.vin || '',
  };
}
