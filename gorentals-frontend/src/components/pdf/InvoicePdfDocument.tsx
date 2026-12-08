import React from 'react';
import { Document, Page, Text, View, StyleSheet } from '@react-pdf/renderer';
import type { InvoiceBookingData } from '@/utils/downloadInvoice';

const styles = StyleSheet.create({
  page: {
    padding: 36,
    fontFamily: 'Helvetica',
    fontSize: 10,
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
  brandSubtitle: {
    fontSize: 8,
    color: '#6b7280',
    marginTop: 2,
  },
  invoiceTitleBlock: {
    alignItems: 'flex-end',
  },
  invoiceTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#0f172a',
  },
  invoiceMeta: {
    fontSize: 9,
    color: '#4b5563',
    marginTop: 3,
  },
  statusBadge: {
    backgroundColor: '#ecfdf5',
    color: '#059669',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    fontSize: 8,
    fontWeight: 'bold',
    marginTop: 6,
  },
  grid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  card: {
    width: '48%',
    backgroundColor: '#f8fafc',
    padding: 12,
    borderRadius: 6,
  },
  cardTitle: {
    fontSize: 9,
    fontWeight: 'bold',
    color: '#64748b',
    textTransform: 'uppercase',
    marginBottom: 6,
  },
  cardValue: {
    fontSize: 10,
    color: '#0f172a',
    marginBottom: 3,
  },
  table: {
    marginBottom: 20,
  },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: '#f1f5f9',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  tableHeaderCol: {
    fontSize: 9,
    fontWeight: 'bold',
    color: '#475569',
  },
  tableRow: {
    flexDirection: 'row',
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  tableCol: {
    fontSize: 9,
    color: '#1e293b',
  },
  colDesc: { width: '45%' },
  colRate: { width: '20%', textAlign: 'right' },
  colDays: { width: '15%', textAlign: 'center' },
  colAmount: { width: '20%', textAlign: 'right' },
  summarySection: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginBottom: 24,
  },
  summaryBlock: {
    width: '50%',
    padding: 10,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  summaryLabel: {
    fontSize: 9,
    color: '#64748b',
  },
  summaryValue: {
    fontSize: 9,
    color: '#0f172a',
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1.5,
    borderTopColor: '#0f172a',
    paddingTop: 8,
    marginTop: 6,
  },
  totalLabel: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#0f172a',
  },
  totalValue: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#10b981',
  },
  footer: {
    marginTop: 'auto',
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    paddingTop: 12,
  },
  footerText: {
    fontSize: 8,
    color: '#94a3b8',
    textAlign: 'center',
    marginBottom: 3,
  },
});

export interface InvoicePdfDocumentProps {
  data: InvoiceBookingData;
}

export function InvoicePdfDocument({ data }: InvoicePdfDocumentProps) {
  return (
    <Document title={`GoRentls_Invoice_${data.id}`} author="GoRentls Platform">
      <Page size="A4" style={styles.page}>
        {/* Header */}
        <View style={styles.header}>
          <View>
            <Text style={styles.brand}>GoRentls</Text>
            <Text style={styles.brandSubtitle}>Commercial Travel Fleet Marketplace</Text>
          </View>
          <View style={styles.invoiceTitleBlock}>
            <Text style={styles.invoiceTitle}>TAX INVOICE</Text>
            <Text style={styles.invoiceMeta}>Invoice #{data.id}</Text>
            <Text style={styles.invoiceMeta}>Date: {data.paidAt}</Text>
            <Text style={styles.statusBadge}>Razorpay-Secured Advance Token Booking</Text>
          </View>
        </View>

        {/* Customer & Owner Info */}
        <View style={styles.grid}>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Billed To (Renter)</Text>
            <Text style={[styles.cardValue, { fontWeight: 'bold' }]}>{data.renter.name}</Text>
            <Text style={styles.cardValue}>{data.renter.email}</Text>
            {data.renter.phone ? <Text style={styles.cardValue}>{data.renter.phone}</Text> : null}
          </View>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Fulfilled By (Owner)</Text>
            <Text style={[styles.cardValue, { fontWeight: 'bold' }]}>{data.owner.storeName || data.owner.name}</Text>
            <Text style={styles.cardValue}>Contact: {data.owner.name}</Text>
            <Text style={styles.cardValue}>Rental: {data.startDate} to {data.endDate}</Text>
          </View>
        </View>

        {/* Line Items Table */}
        <View style={styles.table}>
          <View style={styles.tableHeader}>
            <Text style={[styles.tableHeaderCol, styles.colDesc]}>Rental Item Description</Text>
            <Text style={[styles.tableHeaderCol, styles.colRate]}>Daily Rate (INR)</Text>
            <Text style={[styles.tableHeaderCol, styles.colDays]}>Days</Text>
            <Text style={[styles.tableHeaderCol, styles.colAmount]}>Subtotal (INR)</Text>
          </View>
          <View style={styles.tableRow}>
            <Text style={[styles.tableCol, styles.colDesc, { fontWeight: 'bold' }]}>{data.listing.title}</Text>
            <Text style={[styles.tableCol, styles.colRate]}>{data.listing.pricePerDay.toLocaleString('en-IN')}</Text>
            <Text style={[styles.tableCol, styles.colDays]}>{data.totalDays}</Text>
            <Text style={[styles.tableCol, styles.colAmount]}>{data.subtotal.toLocaleString('en-IN')}</Text>
          </View>
        </View>

        {/* Financial Summary */}
        <View style={styles.summarySection}>
          <View style={styles.summaryBlock}>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Rental Subtotal:</Text>
              <Text style={styles.summaryValue}>INR {data.subtotal.toLocaleString('en-IN')}</Text>
            </View>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Platform Service Fee (5%):</Text>
              <Text style={styles.summaryValue}>INR {data.platformFee.toLocaleString('en-IN')}</Text>
            </View>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Payment Method:</Text>
              <Text style={styles.summaryValue}>{data.paymentMethod}</Text>
            </View>
            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>Total Paid:</Text>
              <Text style={styles.totalValue}>INR {data.totalAmount.toLocaleString('en-IN')}</Text>
            </View>
          </View>
        </View>

        {/* Footer */}
        <View style={styles.footer}>
          <Text style={styles.footerText}>
            Thank you for renting with GoRentls! All rentals are protected by GoRentls Escrow Protection.
          </Text>
          <Text style={styles.footerText}>
            This is a computer-generated receipt and requires no physical signature.
          </Text>
        </View>
      </Page>
    </Document>
  );
}

export default InvoicePdfDocument;
