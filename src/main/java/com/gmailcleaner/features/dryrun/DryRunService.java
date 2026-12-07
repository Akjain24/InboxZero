package com.gmailcleaner.features.dryrun;

import com.gmailcleaner.shared.BatchExecutionService;
import com.gmailcleaner.shared.GmailClient;
import com.google.api.services.gmail.model.Message;
import com.google.api.services.gmail.model.MessagePartHeader;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

/**
 * Day 1 Feature: Read-only dry-run preview of messages matching a Gmail query.
 * Never mutates labels or deletes messages.
 */
public class DryRunService {

    public static final int DEFAULT_SAMPLE_LIMIT = 5;
    static final List<String> PREVIEW_HEADERS = List.of("From", "Subject", "Date");

    private final BatchExecutionService batchService;
    private final GmailClient gmailClient;

    public DryRunService(BatchExecutionService batchService, GmailClient gmailClient) {
        this.batchService = Objects.requireNonNull(batchService, "batchService must not be null");
        this.gmailClient = Objects.requireNonNull(gmailClient, "gmailClient must not be null");
    }

    /**
     * Counts all messages matching {@code query} and fetches up to {@link #DEFAULT_SAMPLE_LIMIT} previews.
     */
    public DryRunResult preview(String query) throws IOException {
        return preview(query, DEFAULT_SAMPLE_LIMIT);
    }

    /**
     * Counts all messages matching {@code query} and fetches up to {@code sampleLimit} metadata previews.
     */
    public DryRunResult preview(String query, int sampleLimit) throws IOException {
        if (query == null || query.isBlank()) {
            throw new IllegalArgumentException("query must not be blank");
        }
        if (sampleLimit < 0) {
            throw new IllegalArgumentException("sampleLimit must be >= 0");
        }

        long startTime = System.currentTimeMillis();
        List<String> matchedIds = batchService.fetchAllMessageIds(query);

        if (matchedIds.isEmpty() || sampleLimit == 0) {
            return new DryRunResult(query, matchedIds.size(), List.of(), System.currentTimeMillis() - startTime);
        }

        int previewCount = Math.min(sampleLimit, matchedIds.size());
        List<EmailPreview> samples = new ArrayList<>(previewCount);
        for (int i = 0; i < previewCount; i++) {
            Message message = gmailClient.getMessageMetadata(matchedIds.get(i), PREVIEW_HEADERS);
            samples.add(toPreview(matchedIds.get(i), message));
        }

        return new DryRunResult(
                query,
                matchedIds.size(),
                List.copyOf(samples),
                System.currentTimeMillis() - startTime
        );
    }

    private static EmailPreview toPreview(String fallbackId, Message message) {
        if (message == null) {
            return new EmailPreview(fallbackId, "(unknown)", "(no subject)", "", "");
        }
        List<MessagePartHeader> headers = message.getPayload() != null ? message.getPayload().getHeaders() : null;
        String from = findHeader(headers, "From", "(unknown)");
        String subject = findHeader(headers, "Subject", "(no subject)");
        String date = findHeader(headers, "Date", "");
        String snippet = message.getSnippet() != null ? message.getSnippet() : "";
        String id = message.getId() != null ? message.getId() : fallbackId;
        return new EmailPreview(id, from, subject, date, snippet);
    }

    private static String findHeader(List<MessagePartHeader> headers, String name, String fallback) {
        if (headers == null) {
            return fallback;
        }
        for (MessagePartHeader header : headers) {
            if (name.equalsIgnoreCase(header.getName()) && header.getValue() != null && !header.getValue().isBlank()) {
                return header.getValue();
            }
        }
        return fallback;
    }
}
