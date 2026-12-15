package com.gmailcleaner.features.topsenders;

import com.gmailcleaner.shared.BatchExecutionService;
import com.gmailcleaner.shared.GmailClient;
import com.google.api.services.gmail.model.Message;
import com.google.api.services.gmail.model.MessagePartHeader;

import java.io.IOException;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;

/**
 * Day 6 Feature: Top Senders Leaderboard ("Who Spams You Most") with optional
 * dry-run and bulk cleanup for a selected sender.
 */
public class TopSendersService {

    public static final int DEFAULT_SCAN_LIMIT = 200;
    public static final int DEFAULT_TOP_N = 10;
    static final List<String> SENDER_HEADERS = List.of("From");
    static final String UNKNOWN_SENDER = "(unknown)";

    private final BatchExecutionService batchService;
    private final GmailClient gmailClient;

    public TopSendersService(BatchExecutionService batchService, GmailClient gmailClient) {
        this.batchService = Objects.requireNonNull(batchService, "batchService must not be null");
        this.gmailClient = Objects.requireNonNull(gmailClient, "gmailClient must not be null");
    }

    /**
     * Scans up to {@link #DEFAULT_SCAN_LIMIT} messages matching {@code query} and returns
     * the top {@link #DEFAULT_TOP_N} senders ranked by message count.
     */
    public TopSendersResult analyze(String query) throws IOException {
        return analyze(query, DEFAULT_SCAN_LIMIT, DEFAULT_TOP_N);
    }

    /**
     * Scans up to {@code scanLimit} messages matching {@code query} and returns
     * the top {@code topN} senders ranked descending by message count.
     */
    public TopSendersResult analyze(String query, int scanLimit, int topN) throws IOException {
        if (query == null || query.isBlank()) {
            throw new IllegalArgumentException("query must not be blank");
        }
        if (scanLimit <= 0) {
            throw new IllegalArgumentException("scanLimit must be > 0");
        }
        if (topN <= 0) {
            throw new IllegalArgumentException("topN must be > 0");
        }

        long startTime = System.currentTimeMillis();
        String normalizedQuery = query.trim();
        List<String> matchedIds = batchService.fetchAllMessageIds(normalizedQuery);

        if (matchedIds.isEmpty()) {
            return new TopSendersResult(
                    normalizedQuery,
                    0,
                    0,
                    List.of(),
                    System.currentTimeMillis() - startTime
            );
        }

        int scanCount = Math.min(scanLimit, matchedIds.size());
        Map<String, SenderAccumulator> counts = new LinkedHashMap<>();

        for (int i = 0; i < scanCount; i++) {
            Message message = gmailClient.getMessageMetadata(matchedIds.get(i), SENDER_HEADERS);
            ParsedSender parsed = parseFromHeader(extractFromHeader(message));
            SenderAccumulator acc = counts.computeIfAbsent(parsed.email(), SenderAccumulator::new);
            acc.record(parsed.displayName());
        }

        List<SenderStat> leaderboard = counts.values().stream()
                .sorted(Comparator.comparingInt(SenderAccumulator::count).reversed()
                        .thenComparing(SenderAccumulator::email))
                .limit(topN)
                .map(acc -> acc.toStat(scanCount))
                .toList();

        return new TopSendersResult(
                normalizedQuery,
                matchedIds.size(),
                scanCount,
                leaderboard,
                System.currentTimeMillis() - startTime
        );
    }

    /**
     * Dry-run preview of all messages matching {@code senderEmail} (and optional {@code baseQuery}).
     */
    public SenderCleanResult previewCleanSender(
            String senderEmail,
            String baseQuery,
            SenderCleanAction action) throws IOException, InterruptedException {
        return executeClean(senderEmail, baseQuery, action, true);
    }

    /**
     * Executes the given bulk action across all messages from {@code senderEmail}.
     */
    public SenderCleanResult cleanSender(
            String senderEmail,
            String baseQuery,
            SenderCleanAction action) throws IOException, InterruptedException {
        return executeClean(senderEmail, baseQuery, action, false);
    }

    /**
     * Finds matching messages from {@code senderEmail} and applies {@code action} unless {@code dryRun} is true.
     */
    public SenderCleanResult cleanSender(
            String senderEmail,
            String baseQuery,
            SenderCleanAction action,
            boolean dryRun) throws IOException, InterruptedException {
        return executeClean(senderEmail, baseQuery, action, dryRun);
    }

    private SenderCleanResult executeClean(
            String senderEmail,
            String baseQuery,
            SenderCleanAction action,
            boolean dryRun) throws IOException, InterruptedException {
        Objects.requireNonNull(action, "action must not be null");

        long startTime = System.currentTimeMillis();
        String query = action.buildQuery(senderEmail, baseQuery);
        String normalizedEmail = senderEmail.trim().toLowerCase(Locale.ROOT);
        List<String> messageIds = batchService.fetchAllMessageIds(query);

        if (messageIds.isEmpty() || dryRun) {
            return new SenderCleanResult(
                    normalizedEmail,
                    action,
                    query,
                    messageIds.size(),
                    0,
                    dryRun,
                    System.currentTimeMillis() - startTime
            );
        }

        int processed = batchService.batchModifyLabels(
                messageIds,
                action.addLabelIds(),
                action.removeLabelIds()
        );

        return new SenderCleanResult(
                normalizedEmail,
                action,
                query,
                messageIds.size(),
                processed,
                false,
                System.currentTimeMillis() - startTime
        );
    }

    private static String extractFromHeader(Message message) {
        if (message == null || message.getPayload() == null || message.getPayload().getHeaders() == null) {
            return null;
        }
        for (MessagePartHeader header : message.getPayload().getHeaders()) {
            if ("From".equalsIgnoreCase(header.getName())
                    && header.getValue() != null
                    && !header.getValue().isBlank()) {
                return header.getValue();
            }
        }
        return null;
    }

    static ParsedSender parseFromHeader(String rawFrom) {
        if (rawFrom == null || rawFrom.isBlank()) {
            return new ParsedSender(UNKNOWN_SENDER, "");
        }

        String trimmed = rawFrom.trim();
        int lt = trimmed.lastIndexOf('<');
        int gt = trimmed.lastIndexOf('>');
        if (lt >= 0 && gt > lt) {
            String email = trimmed.substring(lt + 1, gt).trim().toLowerCase(Locale.ROOT);
            String name = stripSurroundingQuotes(trimmed.substring(0, lt).trim());
            if (email.isEmpty()) {
                return new ParsedSender(UNKNOWN_SENDER, name);
            }
            return new ParsedSender(email, name);
        }

        return new ParsedSender(trimmed.toLowerCase(Locale.ROOT), "");
    }

    private static String stripSurroundingQuotes(String value) {
        if (value.length() >= 2 && value.startsWith("\"") && value.endsWith("\"")) {
            return value.substring(1, value.length() - 1).trim();
        }
        return value;
    }

    record ParsedSender(String email, String displayName) {
    }

    private static final class SenderAccumulator {
        private final String email;
        private String displayName = "";
        private int count;

        private SenderAccumulator(String email) {
            this.email = email;
        }

        private void record(String candidateName) {
            count++;
            if (displayName.isEmpty() && candidateName != null && !candidateName.isBlank()) {
                displayName = candidateName;
            }
        }

        private String email() {
            return email;
        }

        private int count() {
            return count;
        }

        private SenderStat toStat(int totalScanned) {
            double share = totalScanned == 0 ? 0.0 : (count * 100.0) / totalScanned;
            return new SenderStat(email, displayName, count, share);
        }
    }
}
