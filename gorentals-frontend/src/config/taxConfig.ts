/**
 * Travel Vehicle Taxation & Commercial Booking Configuration
 *
 * IMPORTANT STATUTORY NOTE:
 * TODO: Confirm with Chartered Accountant (CA) for 2025/2026 GST rate revisions
 * and applicability of Section 9(5) (e-commerce operator liability for passenger transport)
 * and Section 52 (TCS deduction on booking tokens).
 */

export interface TaxBracket {
  sacCode: string;
  description: string;
  gstRate: number; // e.g. 0.05 for 5%, 0.18 for 18%
  cgstRate: number;
  sgstRate: number;
  itcAvailable: boolean;
}

export const VEHICLE_TAX_CONFIG = {
  // Self-Drive Vehicle Rental (Leasing without operator): SAC 997311
  SELF_DRIVE: {
    sacCode: '997311',
    description: 'Leasing or rental services of motor vehicles without operator',
    gstRate: 0.18,
    cgstRate: 0.09,
    sgstRate: 0.09,
    itcAvailable: true,
  } as TaxBracket,

  // Chauffeured Passenger Transport (Rental with operator / Tour Charters): SAC 9964 / 9966
  WITH_DRIVER: {
    sacCode: '9966',
    description: 'Rental services of transport vehicles with operator / passenger transport',
    // Default 5% without Input Tax Credit (standard commercial charter treatment)
    // Alternatively 12% with ITC where opted by operator
    gstRate: 0.05,
    cgstRate: 0.025,
    sgstRate: 0.025,
    itcAvailable: false,
  } as TaxBracket,

  // TDS under Section 194-O (E-commerce operator to resident participant)
  TDS_SECTION_194O_RATE: 0.001, // 0.1%

  // TCS under Section 52 of CGST Act (1% total: 0.5% CGST + 0.5% SGST)
  TCS_SECTION_52_RATE: 0.01,

  // Online Booking Token Advance: Default 20% platform lock fee
  TOKEN_ADVANCE_PERCENTAGE: 0.20,
} as const;

/**
 * Returns applicable tax bracket for a given category and driver option.
 */
export function getTaxBracket(category: string, driverOption: 'self_drive' | 'with_driver'): TaxBracket {
  if (driverOption === 'with_driver') {
    return VEHICLE_TAX_CONFIG.WITH_DRIVER;
  }
  return VEHICLE_TAX_CONFIG.SELF_DRIVE;
}
