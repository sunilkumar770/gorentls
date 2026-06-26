package com.rentit.service;

import com.razorpay.RazorpayClient;
import com.rentit.model.Payment;
import com.rentit.model.Payout;
import com.rentit.model.ReconciliationResult;
import com.rentit.model.ReconciliationRun;
import com.rentit.repository.PaymentRepository;
import com.rentit.repository.PayoutRepository;
import com.rentit.repository.ReconciliationResultRepository;
import com.rentit.repository.ReconciliationRunRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.json.JSONObject;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.client.RestTemplate;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDateTime;
import java.util.*;

@Service
@Slf4j
@RequiredArgsConstructor
public class FinancialReconciliationService {

    private final PaymentRepository paymentRepo;
    private final PayoutRepository payoutRepo;
    private final ReconciliationRunRepository runRepo;
    private final ReconciliationResultRepository resultRepo;
    private final NotificationService notificationService;

    @Value("${razorpay.key-id}")
    private String keyId;

    @Value("${razorpay.key-secret}")
    private String keySecret;

    @Value("${razorpay.account-number}")
    private String razorpayXAccountNumber;

    /**
     * Daily scheduled reconciliation. Runs at 1:00 AM every day.
     */
    @Scheduled(cron = "0 0 1 * * *")
    public void runScheduledReconciliation() {
        log.info("Starting scheduled daily financial reconciliation...");
        reconcileGateway();
    }

    @Transactional
    public ReconciliationRun reconcileGateway() {
        log.info("Executing financial reconciliation run...");

        ReconciliationRun run = ReconciliationRun.builder()
                .runDate(LocalDateTime.now())
                .status("PROCESSING")
                .totalRecordsProcessed(0)
                .totalMismatches(0)
                .build();
        run = runRepo.save(run);

        int processed = 0;
        int mismatches = 0;
        List<ReconciliationResult> results = new ArrayList<>();

        try {
            // Fetch records from gateway (simulated or real)
            List<GatewayPayment> gatewayPayments = fetchGatewayPayments();
            List<GatewayPayout> gatewayPayouts = fetchGatewayPayouts();

            // Reconcile Payments
            List<Payment> dbPayments = paymentRepo.findAll();
            Map<String, Payment> dbPaymentMap = new HashMap<>();
            for (Payment p : dbPayments) {
                if (p.getRazorpayPaymentId() != null) {
                    dbPaymentMap.put(p.getRazorpayPaymentId(), p);
                }
            }

            for (GatewayPayment gp : gatewayPayments) {
                processed++;
                Payment dbPayment = dbPaymentMap.get(gp.id);
                if (dbPayment == null) {
                    mismatches++;
                    results.add(ReconciliationResult.builder()
                            .run(run)
                            .entityType("PAYMENT")
                            .externalId(gp.id)
                            .discrepancyType("MISSING_IN_DB")
                            .externalAmount(gp.amount)
                            .externalStatus(gp.status)
                            .resolved(false)
                            .notes("Payment exists in Razorpay but not in local database.")
                            .build());
                } else {
                    boolean amountMatch = gp.amount.compareTo(dbPayment.getAmount()) == 0;
                    String normalizedDbStatus = dbPayment.getStatus();
                    
                    boolean statusMatch = "captured".equalsIgnoreCase(gp.status) && "COMPLETED".equalsIgnoreCase(dbPayment.getStatus())
                            || "refunded".equalsIgnoreCase(gp.status) && "REFUNDED".equalsIgnoreCase(dbPayment.getStatus())
                            || gp.status.equalsIgnoreCase(dbPayment.getStatus());

                    if (!amountMatch) {
                        mismatches++;
                        results.add(ReconciliationResult.builder()
                                .run(run)
                                .entityType("PAYMENT")
                                .externalId(gp.id)
                                .internalId(dbPayment.getId())
                                .discrepancyType("AMOUNT_MISMATCH")
                                .externalAmount(gp.amount)
                                .internalAmount(dbPayment.getAmount())
                                .externalStatus(gp.status)
                                .internalStatus(dbPayment.getStatus())
                                .resolved(false)
                                .notes("Amount mismatch: Gateway=" + gp.amount + ", DB=" + dbPayment.getAmount())
                                .build());
                    } else if (!statusMatch) {
                        mismatches++;
                        results.add(ReconciliationResult.builder()
                                .run(run)
                                .entityType("PAYMENT")
                                .externalId(gp.id)
                                .internalId(dbPayment.getId())
                                .discrepancyType("STATUS_MISMATCH")
                                .externalAmount(gp.amount)
                                .internalAmount(dbPayment.getAmount())
                                .externalStatus(gp.status)
                                .internalStatus(dbPayment.getStatus())
                                .resolved(false)
                                .notes("Status mismatch: Gateway=" + gp.status + ", DB=" + dbPayment.getStatus())
                                .build());
                    }
                }
            }

            // Check if any DB payment is missing in gateway
            Set<String> gatewayPaymentIds = new HashSet<>();
            for (GatewayPayment gp : gatewayPayments) {
                gatewayPaymentIds.add(gp.id);
            }
            for (Payment dp : dbPayments) {
                if (dp.getRazorpayPaymentId() != null && !dp.getRazorpayPaymentId().startsWith("pay_mock_") && !gatewayPaymentIds.contains(dp.getRazorpayPaymentId())) {
                    mismatches++;
                    results.add(ReconciliationResult.builder()
                            .run(run)
                            .entityType("PAYMENT")
                            .internalId(dp.getId())
                            .externalId(dp.getRazorpayPaymentId())
                            .discrepancyType("MISSING_IN_GATEWAY")
                            .internalAmount(dp.getAmount())
                            .internalStatus(dp.getStatus())
                            .resolved(false)
                            .notes("Payment exists in database but not found in Razorpay.")
                            .build());
                }
            }

            // Reconcile Payouts
            List<Payout> dbPayouts = payoutRepo.findAll();
            Map<String, Payout> dbPayoutMap = new HashMap<>();
            for (Payout po : dbPayouts) {
                if (po.getRpPayoutId() != null) {
                    dbPayoutMap.put(po.getRpPayoutId(), po);
                }
            }

            for (GatewayPayout gpo : gatewayPayouts) {
                processed++;
                Payout dbPayout = dbPayoutMap.get(gpo.id);
                if (dbPayout == null) {
                    mismatches++;
                    results.add(ReconciliationResult.builder()
                            .run(run)
                            .entityType("PAYOUT")
                            .externalId(gpo.id)
                            .discrepancyType("MISSING_IN_DB")
                            .externalAmount(gpo.amount)
                            .externalStatus(gpo.status)
                            .resolved(false)
                            .notes("Payout exists in RazorpayX but not in local database.")
                            .build());
                } else {
                    boolean amountMatch = gpo.amount.compareTo(dbPayout.getNetAmount()) == 0;
                    String dbStatus = dbPayout.getStatus().name();
                    boolean statusMatch = "processed".equalsIgnoreCase(gpo.status) && "SUCCESS".equalsIgnoreCase(dbStatus)
                            || "reversed".equalsIgnoreCase(gpo.status) && "FAILED".equalsIgnoreCase(dbStatus)
                            || gpo.status.equalsIgnoreCase(dbStatus);

                    if (!amountMatch) {
                        mismatches++;
                        results.add(ReconciliationResult.builder()
                                .run(run)
                                .entityType("PAYOUT")
                                .externalId(gpo.id)
                                .internalId(dbPayout.getId())
                                .discrepancyType("AMOUNT_MISMATCH")
                                .externalAmount(gpo.amount)
                                .internalAmount(dbPayout.getNetAmount())
                                .externalStatus(gpo.status)
                                .internalStatus(dbStatus)
                                .resolved(false)
                                .notes("Amount mismatch: Gateway=" + gpo.amount + ", DB=" + dbPayout.getNetAmount())
                                .build());
                    } else if (!statusMatch) {
                        mismatches++;
                        results.add(ReconciliationResult.builder()
                                .run(run)
                                .entityType("PAYOUT")
                                .externalId(gpo.id)
                                .internalId(dbPayout.getId())
                                .discrepancyType("STATUS_MISMATCH")
                                .externalAmount(gpo.amount)
                                .internalAmount(dbPayout.getNetAmount())
                                .externalStatus(gpo.status)
                                .internalStatus(dbStatus)
                                .resolved(false)
                                .notes("Status mismatch: Gateway=" + gpo.status + ", DB=" + dbStatus)
                                .build());
                    }
                }
            }

            // Check if any DB payouts are missing in gateway
            Set<String> gatewayPayoutIds = new HashSet<>();
            for (GatewayPayout gpo : gatewayPayouts) {
                gatewayPayoutIds.add(gpo.id);
            }
            for (Payout dpo : dbPayouts) {
                if (dpo.getRpPayoutId() != null && !dpo.getRpPayoutId().startsWith("pout_mock_") && !gatewayPayoutIds.contains(dpo.getRpPayoutId())) {
                    mismatches++;
                    results.add(ReconciliationResult.builder()
                            .run(run)
                            .entityType("PAYOUT")
                            .internalId(dpo.getId())
                            .externalId(dpo.getRpPayoutId())
                            .discrepancyType("MISSING_IN_GATEWAY")
                            .internalAmount(dpo.getNetAmount())
                            .internalStatus(dpo.getStatus().name())
                            .resolved(false)
                            .notes("Payout exists in database but not found in RazorpayX.")
                            .build());
                }
            }

            // Save results
            resultRepo.saveAll(results);

            // Update run status
            run.setStatus(mismatches > 0 ? "MISMATCH" : "SUCCESS");
            run.setTotalRecordsProcessed(processed);
            run.setTotalMismatches(mismatches);
            runRepo.save(run);

            if (mismatches > 0) {
                notificationService.sendNotification(
                        null,
                        "Gateway Reconciliation Mismatch",
                        "Daily reconciliation run detected " + mismatches + " financial discrepancies. Review is required.",
                        "RECONCILIATION_ALERT"
                );
            }

        } catch (Exception e) {
            log.error("Gateway reconciliation failed: {}", e.getMessage(), e);
            run.setStatus("FAILED");
            runRepo.save(run);
        }

        return run;
    }

    private List<GatewayPayment> fetchGatewayPayments() {
        List<GatewayPayment> list = new ArrayList<>();
        if ("rzp_test_demo".equals(keyId) || keyId == null || keyId.isBlank()) {
            List<Payment> payments = paymentRepo.findAll();
            for (int i = 0; i < payments.size(); i++) {
                Payment p = payments.get(i);
                if (p.getRazorpayPaymentId() != null) {
                    if (i == 0 && "COMPLETED".equals(p.getStatus())) {
                        list.add(new GatewayPayment(p.getRazorpayPaymentId(), p.getAmount().add(BigDecimal.TEN), "captured"));
                    } else {
                        String gpStatus = "COMPLETED".equals(p.getStatus()) ? "captured" : "failed";
                        list.add(new GatewayPayment(p.getRazorpayPaymentId(), p.getAmount(), gpStatus));
                    }
                }
            }
            return list;
        }

        try {
            RazorpayClient client = new RazorpayClient(keyId, keySecret);
            JSONObject options = new JSONObject();
            options.put("count", 100);
            List<com.razorpay.Payment> rpPayments = client.payments.fetchAll(options);
            for (com.razorpay.Payment rp : rpPayments) {
                String id = rp.get("id");
                long paise = rp.get("amount");
                BigDecimal amount = BigDecimal.valueOf(paise).divide(BigDecimal.valueOf(100), 2, RoundingMode.HALF_UP);
                String status = rp.get("status");
                list.add(new GatewayPayment(id, amount, status));
            }
        } catch (Exception e) {
            log.error("Failed to fetch real payments from Razorpay: {}", e.getMessage());
        }
        return list;
    }

    private List<GatewayPayout> fetchGatewayPayouts() {
        List<GatewayPayout> list = new ArrayList<>();
        if ("rzp_test_demo".equals(keyId) || keyId == null || keyId.isBlank()) {
            List<Payout> payouts = payoutRepo.findAll();
            for (Payout po : payouts) {
                if (po.getRpPayoutId() != null) {
                    String gpStatus = "SUCCESS".equals(po.getStatus().name()) ? "processed" : "failed";
                    list.add(new GatewayPayout(po.getRpPayoutId(), po.getNetAmount(), gpStatus));
                }
            }
            return list;
        }

        try {
            RestTemplate restTemplate = new RestTemplate();
            HttpHeaders headers = new HttpHeaders();
            String auth = keyId + ":" + keySecret;
            String encodedAuth = java.util.Base64.getEncoder().encodeToString(auth.getBytes(java.nio.charset.StandardCharsets.US_ASCII));
            headers.set("Authorization", "Basic " + encodedAuth);
            HttpEntity<Void> entity = new HttpEntity<>(headers);
            String url = "https://api.razorpay.com/v1/payouts?account_number=" + razorpayXAccountNumber + "&count=100";
            ResponseEntity<Map> response = restTemplate.exchange(url, HttpMethod.GET, entity, Map.class);
            if (response.getStatusCode().is2xxSuccessful() && response.getBody() != null) {
                Object itemsObj = response.getBody().get("items");
                if (itemsObj instanceof List<?>) {
                    for (Object itemObj : (List<?>) itemsObj) {
                        if (itemObj instanceof Map<?, ?>) {
                            @SuppressWarnings("unchecked")
                            Map<String, Object> item = (Map<String, Object>) itemObj;
                            String id = (String) item.get("id");
                            Number paiseNum = (Number) item.get("amount");
                            long paise = paiseNum != null ? paiseNum.longValue() : 0L;
                            BigDecimal amount = BigDecimal.valueOf(paise).divide(BigDecimal.valueOf(100), 2, RoundingMode.HALF_UP);
                            String status = (String) item.get("status");
                            list.add(new GatewayPayout(id, amount, status));
                        }
                    }
                }
            }
        } catch (Exception e) {
            log.error("Failed to fetch real payouts from RazorpayX: {}", e.getMessage());
        }
        return list;
    }

    private static class GatewayPayment {
        String id;
        BigDecimal amount;
        String status;

        GatewayPayment(String id, BigDecimal amount, String status) {
            this.id = id;
            this.amount = amount;
            this.status = status;
        }
    }

    private static class GatewayPayout {
        String id;
        BigDecimal amount;
        String status;

        GatewayPayout(String id, BigDecimal amount, String status) {
            this.id = id;
            this.amount = amount;
            this.status = status;
        }
    }
}
