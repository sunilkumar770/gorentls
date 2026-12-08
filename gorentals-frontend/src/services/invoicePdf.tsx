import React from 'react';
import { renderToBuffer, Document, Page, Text, View, StyleSheet } from '@react-pdf/renderer';
import { formatInvoiceBookingData } from '@/utils/downloadInvoice';

const styles = StyleSheet.create({
  page: {
    padding: 36,
    fontSize: 10,
    fontFamily: 'Helvetica',
    color: '#111827',
    backgroundColor: '#ffffff',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    borderBottomWidth: 2,
    borderBottomColor: '#10b981',
    paddingBottom: 16,
    marginBottom: 20,
  },
  brand: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#10b981',
  },
  sub: {
    fontSize: 9,
    color: '#6b7280',
    marginTop: 2,
  },
  right: {
    textAlign: 'right',
  },
  bold: {
    fontWeight: 'bold',
  },
  section: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  card: {
    width: '48%',
    backgroundColor: '#f8fafc',
    padding: 12,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  label: {
    fontSize: 9,
    color: '#64748b',
    fontWeight: 'bold',
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  table: {
    marginBottom: 20,
  },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: '#f0fdf4',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#d1fae5',
  },
  tableRow: {
    flexDirection: 'row',
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  totalsBox: {
    width: 240,
    marginLeft: 'auto',
    marginBottom: 20,
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 4,
    borderBottomWidth: 1,
    borderBottomColor: '#f3f4f6',
  },
  totalFinal: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 8,
    marginTop: 4,
    borderTopWidth: 2,
    borderTopColor: '#e5e7eb',
    fontSize: 13,
    fontWeight: 'bold',
    color: '#10b981',
  },
  badge: {
    backgroundColor: '#f0fdf4',
    padding: 12,
    borderLeftWidth: 4,
    borderLeftColor: '#10b981',
    borderRadius: 4,
    marginBottom: 20,
  },
  footer: {
    marginTop: 'auto',
    borderTopWidth: 1,
    borderTopColor: '#e5e7eb',
    paddingTop: 12,
  },
  footerText: {
    fontSize: 8,
    color: '#94a3b8',
    textAlign: 'center',
    marginBottom: 2,
  },
});

export function InvoiceDocument({ booking }: { booking: any }) {
  const data = formatInvoiceBookingData(booking);

  return (
    <Document title={`GoRentls_Invoice_${data.id}`} author="GoRentls Platform">
      <Page size="A4" style={styles.page}>
        {/* Header */}
        <View style={styles.header}>
          <View>
            <Text style={styles.brand}>GoRentls</Text>
            <Text style={styles.sub}>India's Commercial Travel Fleet Marketplace</Text>
          </View>
          <View style={styles.right}>
            <Text style={[styles.bold, { fontSize: 13, color: '#0f172a' }]}>RENTAL INVOICE</Text>
            <Text style={styles.sub}>Invoice #: GR-{data.id.slice(0, 8)}</Text>
            <Text style={styles.sub}>Date: {data.paidAt}</Text>
          </View>
        </View>

        {/* Customer & Owner Info */}
        <View style={styles.section}>
          <View style={styles.card}>
            <Text style={styles.label}>Renter Details</Text>
            <Text style={[styles.bold, { fontSize: 11, color: '#0f172a' }]}>{data.renter.name}</Text>
            <Text style={{ fontSize: 9, color: '#4b5563', marginTop: 2 }}>{data.renter.email}</Text>
            {data.renter.phone && data.renter.phone !== '—' ? (
              <Text style={{ fontSize: 9, color: '#4b5563', marginTop: 1 }}>{data.renter.phone}</Text>
            ) : null}
          </View>
          <View style={styles.card}>
            <Text style={styles.label}>Owner / Store</Text>
            <Text style={[styles.bold, { fontSize: 11, color: '#0f172a' }]}>
              {data.owner.storeName || data.owner.name}
            </Text>
            {data.owner.name !== (data.owner.storeName || data.owner.name) ? (
              <Text style={{ fontSize: 9, color: '#4b5563', marginTop: 2 }}>Contact: {data.owner.name}</Text>
            ) : null}
            <Text style={{ fontSize: 9, color: '#4b5563', marginTop: 1 }}>{data.owner.city || 'India'}</Text>
          </View>
        </View>

        {/* Line Items Table */}
        <View style={styles.table}>
          <View style={styles.tableHeader}>
            <Text style={[styles.bold, { flex: 2, color: '#065f46', fontSize: 9 }]}>Item Description</Text>
            <Text style={[styles.bold, { flex: 1, textAlign: 'center', color: '#065f46', fontSize: 9 }]}>Duration</Text>
            <Text style={[styles.bold, { flex: 1, textAlign: 'right', color: '#065f46', fontSize: 9 }]}>Rate / Day</Text>
            <Text style={[styles.bold, { flex: 1, textAlign: 'right', color: '#065f46', fontSize: 9 }]}>Amount</Text>
          </View>
          <View style={styles.tableRow}>
            <Text style={[styles.bold, { flex: 2, color: '#111827' }]}>{data.listing.title}</Text>
            <Text style={{ flex: 1, textAlign: 'center', color: '#4b5563', fontSize: 8 }}>
              {data.totalDays} day{data.totalDays > 1 ? 's' : ''}{'\n'}
              ({data.startDate} → {data.endDate})
            </Text>
            <Text style={{ flex: 1, textAlign: 'right', color: '#4b5563' }}>
              ₹{data.listing.pricePerDay.toLocaleString('en-IN')}
            </Text>
            <Text style={[styles.bold, { flex: 1, textAlign: 'right', color: '#111827' }]}>
              ₹{data.subtotal.toLocaleString('en-IN')}
            </Text>
          </View>
        </View>

        {/* Totals Breakdown */}
        <View style={styles.totalsBox}>
          <View style={styles.totalRow}>
            <Text style={{ color: '#6b7280' }}>Rental Subtotal</Text>
            <Text style={[styles.bold, { color: '#111827' }]}>₹{data.subtotal.toLocaleString('en-IN')}</Text>
          </View>
          <View style={styles.totalRow}>
            <Text style={{ color: '#6b7280' }}>Platform Fee ({data.platformFeePct ?? 5}%)</Text>
            <Text style={[styles.bold, { color: '#111827' }]}>₹{data.platformFee.toLocaleString('en-IN')}</Text>
          </View>
          <View style={styles.totalRow}>
            <Text style={{ color: '#6b7280' }}>GST ({data.gstPct ?? 0}%)</Text>
            <Text style={[styles.bold, { color: '#111827' }]}>₹{(data.gstAmount ?? 0).toLocaleString('en-IN')}</Text>
          </View>
          <View style={styles.totalRow}>
            <Text style={{ color: '#6b7280' }}>Security Deposit (Refundable)</Text>
            <Text style={[styles.bold, { color: '#111827' }]}>₹{(data.securityDeposit ?? 0).toLocaleString('en-IN')}</Text>
          </View>
          {(data.advanceAmount ?? 0) > 0 ? (
            <View style={styles.totalRow}>
              <Text style={{ color: '#6b7280' }}>Advance Paid</Text>
              <Text style={[styles.bold, { color: '#111827' }]}>₹{(data.advanceAmount ?? 0).toLocaleString('en-IN')}</Text>
            </View>
          ) : null}
          {(data.remainingAmount ?? 0) > 0 ? (
            <View style={styles.totalRow}>
              <Text style={{ color: '#6b7280' }}>Balance Due at Handover</Text>
              <Text style={[styles.bold, { color: '#111827' }]}>₹{(data.remainingAmount ?? 0).toLocaleString('en-IN')}</Text>
            </View>
          ) : null}
          <View style={styles.totalFinal}>
            <Text>Total Invoice</Text>
            <Text>₹{data.totalAmount.toLocaleString('en-IN')}</Text>
          </View>
        </View>

        {/* Booking & Payment Status Badge */}
        <View style={styles.badge}>
          <Text style={[styles.bold, { color: '#065f46', fontSize: 10 }]}>
            Payment Status: {data.paymentStatus ?? 'PAID'}
          </Text>
          <Text style={{ color: '#4b5563', fontSize: 8, marginTop: 3 }}>
            Booking ID: {data.id} | Booking Status: {data.bookingStatus ?? 'CONFIRMED'} | Method: {data.paymentMethod}
          </Text>
        </View>

        {/* Footer */}
        <View style={styles.footer}>
          <Text style={styles.footerText}>
            GoRentls · India's Commercial Travel Fleet Marketplace · support@gorentls.com · www.gorentls.com
          </Text>
          <Text style={styles.footerText}>
            This is a computer-generated tax invoice. No signature required.
          </Text>
        </View>
      </Page>
    </Document>
  );
}

export async function renderInvoicePdf(booking: any): Promise<Buffer> {
  const buffer = await renderToBuffer(<InvoiceDocument booking={booking} />);
  return Buffer.from(buffer);
}

export default renderInvoicePdf;
