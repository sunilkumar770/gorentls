// src/types/analytics.ts

export interface AnalyticsDataPoint {
  label: string; // e.g. "14:00" for hourly, "22 May" for daily
  timestamp: string; // ISO string
  earnings: number;
  bookings: number;
}

export interface OwnerAnalyticsSummary {
  totalRevenue: number;
  pendingPayout: number;
  totalBookings: number;
  completedBookings: number;
  confirmedBookings: number;
  pendingBookings: number;
  cancelledBookings: number;
  completionRate: number;
  cancellationRate: number;
  averageBookingValue: number;
}

export interface OwnerAnalyticsData {
  today: AnalyticsDataPoint[];
  last7d: AnalyticsDataPoint[];
  last30d: AnalyticsDataPoint[];
  allTime: OwnerAnalyticsSummary;
  listingIds: string[];
}
