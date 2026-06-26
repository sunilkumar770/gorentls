package com.rentit.service;

import com.rentit.model.LedgerTransaction;
import com.rentit.repository.LedgerTransactionRepository;
import com.rentit.security.AuditLog;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;

/**
 * Service to reconcile the internal double-entry ledger.
 * Ensures that for every booking, Sum(Debits) == Sum(Credits).
 */
@Service
@Slf4j
@RequiredArgsConstructor
public class LedgerReconciliationService {

    private final LedgerTransactionRepository ledgerRepo;
    private final NotificationService notificationService;

    /**
     * Periodically scan for unbalanced bookings.
     * Runs every 6 hours.
     */
    @Scheduled(cron = "0 0 */6 * * *")
    @Transactional(readOnly = true)
    public void runScheduledReconciliation() {
        log.info("Starting scheduled ledger reconciliation...");
        reconcileAll();
    }

    /**
     * Manual reconciliation trigger for admins.
     */
    @Transactional(readOnly = true)
    @AuditLog(action = "MANUAL_LEDGER_RECONCILIATION")
    public void reconcileAll() {
        // 1. Unbalanced Bookings
        List<UUID> unbalanced = ledgerRepo.findUnbalancedBookings();
        if (!unbalanced.isEmpty()) {
            log.error("CRITICAL: Found {} unbalanced bookings in the ledger!", unbalanced.size());
            for (UUID bookingId : unbalanced) {
                BigDecimal net = ledgerRepo.totalNetBalanceForBooking(bookingId);
                log.error("Booking {} is unbalanced by ₹{}", bookingId, net);
                notificationService.sendNotification(
                    null,
                    "Financial Inconsistency Detected",
                    "Booking " + bookingId + " has an unbalanced ledger (net: ₹" + net + "). Immediate investigation required.",
                    "FINANCIAL_DISCREPANCY"
                );
            }
        } else {
            log.info("Ledger reconciliation: All bookings are balanced.");
        }

        // 2. Transactions with Null Direction
        List<LedgerTransaction> nullDirections = ledgerRepo.findTransactionsWithNullDirection();
        if (!nullDirections.isEmpty()) {
            log.error("CRITICAL: Found {} ledger transactions with null direction!", nullDirections.size());
            for (LedgerTransaction tx : nullDirections) {
                log.error("LedgerTransaction {} has null direction! Amount: ₹{}", tx.getId(), tx.getAmount());
                notificationService.sendNotification(
                    null,
                    "Ledger Direction Missing",
                    "Transaction " + tx.getId() + " has null direction. Immediate investigation required.",
                    "FINANCIAL_DISCREPANCY"
                );
            }
        }

        // 3. Orphan Transactions (Null Booking ID)
        List<LedgerTransaction> orphans = ledgerRepo.findOrphanTransactions();
        if (!orphans.isEmpty()) {
            log.error("CRITICAL: Found {} orphan ledger transactions (missing booking ID)!", orphans.size());
            for (LedgerTransaction tx : orphans) {
                log.error("LedgerTransaction {} is an orphan! Amount: ₹{}, Account: {}", tx.getId(), tx.getAmount(), tx.getAccount());
                notificationService.sendNotification(
                    null,
                    "Orphan Ledger Posting",
                    "Transaction " + tx.getId() + " has no associated booking ID. Immediate investigation required.",
                    "FINANCIAL_DISCREPANCY"
                );
            }
        }
    }
}
