package com.gmailcleaner.features.topsenders;

import com.gmailcleaner.shared.BatchExecutionService;
import com.gmailcleaner.shared.GmailClient;
import com.google.api.services.gmail.model.Message;
import com.google.api.services.gmail.model.MessagePartHeader;

import java.io.IOException;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;

/**
 * Day 6 Feature: Read-only Top Senders Leaderboard ("Who Spams You Most").
 * Scans message From headers and ranks the highest-volume senders.
 */
public class TopSendersService {

    public static final String DEFAULT_QUERY = "is:unread";
    public static final int DEFAULT_SCAN_LIMIT = 200;
    public static final int DEFAULT_TOP_N = 10;
    static final List<String> FROM_HEADER = List.of("From");

    private final BatchExecutionService batchService;
    private final GmailClient gmailClient;

    public TopSendersService(BatchExecutionService batchService, GmailClient gmailClient) {
        this.batchService = Objects.requireNonNull(batchService, "batchService must not be null");
        this.gmailClient = Objects.requireNonNull(gmailClient, "gmailClient must not be null");
    }

    public TopSendersResult analyze() throws IOException {
        return analyze(DEFAULT_QUERY, DEFAULT_SCAN_LIMIT, DEFAULT_TOP_N);
    }

    public TopSendersResult analyze(String query) throws IOException {
        return analyze(query, DEFAULT_SCAN_LIMIT, DEFAULT_TOP_N);
    }

    /**
     * Scans up to {@code scanLimit} messages matching {@code query} and returns the top {@code topN} senders.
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
        String trimmedQuery = query.trim();
        List<String> messageIds = batchService.fetchAllMessageIds(trimmedQuery);

        if (messageIds.isEmpty()) {
            return new TopSendersResult(trimmedQuery, 0, 0, List.of(), System.currentTimeMillis() - startTime);
        }

        int toScan = Math.min(scanLimit, messageIds.size());
        Map<String, SenderAccumulator> counts = new HashMap<>();

        for (int i = 0; i < toScan; i++) {
            Message message = gmailClient.getMessageMetadata(messageIds.get(i), FROM_HEADER);
            String rawFrom = extractFromHeader(message);
            ParsedSender parsed = parseSender(rawFrom);
            counts.computeIfAbsent(parsed.email(), k -> new SenderAccumulator(parsed.email(), parsed.displayName()))
                    .increment(parsed.displayName());
        }

        List<SenderStat> leaderboard = counts.values().stream()
                .map(acc -> new SenderStat(acc.email, acc.displayName, acc.count))
                .sorted(Comparator.comparingInt(SenderStat::messageCount).reversed()
                        .thenComparing(SenderStat::senderEmail))
                .limit(topN)
                .toList();

        return new TopSendersResult(
                trimmedQuery,
                messageIds.size(),
                toScan,
                leaderboard,
                System.currentTimeMillis() - startTime
        );
    }

    private static String extractFromHeader(Message message) {
        if (message == null || message.getPayload() == null || message.getPayload().getHeaders() == null) {
            return "";
        }
        for (MessagePartHeader header : message.getPayload().getHeaders()) {
            if ("From".equalsIgnoreCase(header.getName()) && header.getValue() != null) {
                return header.getValue().trim();
            }
        }
        return "";
    }

    static ParsedSender parseSender(String rawFrom) {
        if (rawFrom == null || rawFrom.isBlank()) {
            return new ParsedSender("(unknown)", "(unknown)");
        }
        String trimmed = rawFrom.trim();
        int lt = trimmed.lastIndexOf('<');
        int gt = trimmed.lastIndexOf('>');
        if (lt >= 0 && gt > lt + 1) {
            String email = trimmed.substring(lt + 1, gt).trim().toLowerCase(Locale.ROOT);
            String name = trimmed.substring(0, lt).trim().replaceAll("^\"|\"$", "").trim();
            if (email.isEmpty()) {
                return new ParsedSender("(unknown)", "(unknown)");
            }
            return new ParsedSender(email, name.isEmpty() ? email : name);
        }
        String email = trimmed.toLowerCase(Locale.ROOT);
        return new ParsedSender(email, trimmed);
    }

    record ParsedSender(String email, String displayName) {
    }

    private static final class SenderAccumulator {
        private final String email;
        private String displayName;
        private int count;

        private SenderAccumulator(String email, String displayName) {
            this.email = email;
            this.displayName = displayName;
        }

        private void increment(String candidateName) {
            this.count++;
            if (this.displayName.equals(this.email) && !candidateName.equals(this.email)) {
                this.displayName = candidateName;
            }
        }
    }
}
