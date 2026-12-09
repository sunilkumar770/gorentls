// src/components/availability/types.ts
// Single source of truth for Availability Command Center types

export interface BlockedRange {
  id?: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  reason: 'BOOKING' | 'MANUAL' | 'PENDING_REQUEST';
  reasonLabel?: string;
  unitsBlocked?: number;
  fleetUnitId?: string | null;
  unitLabel?: string | null;
  bookingId?: string | null;
  assignedPlate?: string | null;
  bookingStatus?: string | null;
}

export interface FleetUnitItem {
  id: string;
  listingId: string;
  ownerId: string;
  unitLabel: string;
  registrationNumber?: string | null;
  permitType?: string | null;
  permitExpiry?: string | null;
  insuranceExpiry?: string | null;
  fitnessExpiry?: string | null;
  verificationStatus: 'PENDING' | 'VERIFIED' | 'REJECTED';
  unitStatus: 'ACTIVE' | 'MAINTENANCE' | 'INACTIVE';
  notes?: string | null;
}

export interface FleetSummary {
  totalUnits: number;
  activeUnits: number;
  isMultiUnit: boolean;
}

export interface DayCapacityInfo {
  day: string;
  totalUnits: number;
  bookedUnits: number;
  pendingUnits: number;
  manualBlockedUnits: number;
  availableUnits: number;
}

export interface ListingSummary {
  id: string;
  title: string;
  is_published?: boolean;
  price_per_day?: number;
  images?: string[] | null;
  is_available?: boolean;
  nextBookingDate?: string | null;
  fleetTotalUnits?: number;
  fleetActiveUnits?: number;
  fleet_total_units?: number;
  fleet_active_units?: number;
}

export interface DateRange {
  from?: Date;
  to?: Date;
}

export type SyncStatus = 'synced' | 'syncing' | 'error' | 'conflict';

export type DateVisualState =
  | 'available'
  | 'today_available'
  | 'today_blocked'
  | 'past'
  | 'selected_start'
  | 'selected_middle'
  | 'selected_end'
  | 'selected_single'
  | 'booking_reserved'
  | 'manually_blocked'
  | 'pending_review'
  | 'conflicted';

export type BlockReason = 'MAINTENANCE' | 'PERSONAL' | 'UNAVAILABLE' | 'CUSTOM';

export interface AvailabilityManagerProps {
  initialListingId?: string;
  listings?: ListingSummary[];
  onListingChange?: (listingId: string) => void;
  className?: string;
}

export interface InventorySwitcherProps {
  listings: ListingSummary[];
  selectedListingId: string;
  onSelectListing: (listingId: string) => void;
  className?: string;
}

export interface SyncStatusIndicatorProps {
  status: SyncStatus;
  lastSyncedAt?: Date | null;
  onRetry?: () => void;
  className?: string;
}

export interface AvailabilityHeaderProps {
  listingTitle?: string;
  syncStatus: SyncStatus;
  lastSyncedAt?: Date | null;
  onRetry?: () => void;
  fleetSummary?: FleetSummary;
  onOpenManageFleet?: () => void;
  className?: string;
}

export interface CalendarGridProps {
  selectedRange?: DateRange;
  onRangeSelect: (range: DateRange | undefined) => void;
  blockedRanges: BlockedRange[];
  dailyCapacity?: Record<string, DayCapacityInfo>;
  fleetTotalUnits?: number;
  currentMonth: Date;
  onMonthChange: (month: Date) => void;
  className?: string;
}

export interface CalendarDayCellProps {
  date: Date;
  visualState: DateVisualState;
  isSelected: boolean;
  isInRange: boolean;
  isRangeStart: boolean;
  isRangeEnd: boolean;
  isSingleSelected: boolean;
  isToday: boolean;
  isPast: boolean;
  isBookingLocked: boolean;
  isManuallyBlocked: boolean;
  isConflicted: boolean;
  isPendingReview?: boolean;
  blockedReason?: string;
  dayCapacity?: DayCapacityInfo;
  onClick: () => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLButtonElement>) => void;
  className?: string;
}

export interface CalendarLegendProps {
  isMultiUnit?: boolean;
  className?: string;
}

export interface BlockRangeOptions {
  unitsBlocked?: number;
  fleetUnitId?: string | null;
}

export interface ActionPanelProps {
  selectedRange?: DateRange;
  activeListing?: ListingSummary | null;
  blockedRanges: BlockedRange[];
  isSubmitting: boolean;
  onBlockRange: (
    reason: BlockReason,
    note?: string,
    options?: BlockRangeOptions
  ) => Promise<void>;
  onCancel: () => void;
  fleetSummary?: FleetSummary;
  fleetUnits?: FleetUnitItem[];
  minAvailableInSelection?: number;
  onAllocateUnit?: (bookingId: string, fleetUnitId: string) => Promise<void>;
  isOpenMobile?: boolean;
  onCloseMobile?: () => void;
  className?: string;
}

export interface BlockedPeriodsListProps {
  blockedRanges: BlockedRange[];
  onUnblock: (blockId: string) => Promise<void>;
  unblockingId?: string | null;
  className?: string;
}
