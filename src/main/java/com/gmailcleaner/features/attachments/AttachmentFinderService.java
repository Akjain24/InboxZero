package com.gmailcleaner.features.attachments;

import com.gmailcleaner.shared.BatchExecutionService;
import com.gmailcleaner.shared.GmailClient;
import com.google.api.services.gmail.model.Message;

import java.io.IOException;
import java.util.List;
import java.util.Objects;

/**
 * Day 7 Feature: Heavy Attachment Finder ({@code larger:5M} storage saver).
 * Finds oversized emails, estimates reclaimable storage, and optionally archives or trashes them.
 */
public class AttachmentFinderService {

    public static final int DEFAULT_MIN_SIZE_MB = 5;
    public static final int DEFAULT_SIZE_SAMPLE_LIMIT = 50;

    private final BatchExecutionService batchService;
    private final GmailClient gmailClient;
    private final int sizeSampleLimit;

    public AttachmentFinderService(BatchExecutionService batchService, GmailClient gmailClient) {
        this(batchService, gmailClient, DEFAULT_SIZE_SAMPLE_LIMIT);
    }

    public AttachmentFinderService(
            BatchExecutionService batchService,
            GmailClient gmailClient,
            int sizeSampleLimit) {
        this.batchService = Objects.requireNonNull(batchService, "batchService must not be null");
        this.gmailClient = Objects.requireNonNull(gmailClient, "gmailClient must not be null");
        if (sizeSampleLimit < 0) {
            throw new IllegalArgumentException("sizeSampleLimit must be >= 0");
        }
        this.sizeSampleLimit = sizeSampleLimit;
    }

    public static String buildQuery(int minSizeMb) {
        if (minSizeMb <= 0) {
            throw new IllegalArgumentException("minSizeMb must be > 0");
        }
        return "larger:" + minSizeMb + "M";
    }

    public AttachmentCleanResult preview(int minSizeMb, AttachmentCleanAction action)
            throws IOException, InterruptedException {
        return execute(minSizeMb, action, true);
    }

    public AttachmentCleanResult clean(int minSizeMb, AttachmentCleanAction action)
            throws IOException, InterruptedException {
        return execute(minSizeMb, action, false);
    }

    public AttachmentCleanResult clean(int minSizeMb, AttachmentCleanAction action, boolean dryRun)
            throws IOException, InterruptedException {
        return execute(minSizeMb, action, dryRun);
    }

    private AttachmentCleanResult execute(int minSizeMb, AttachmentCleanAction action, boolean dryRun)
            throws IOException, InterruptedException {
        String query = buildQuery(minSizeMb);
        Objects.requireNonNull(action, "action must not be null");

        long startTime = System.currentTimeMillis();
        List<String> messageIds = batchService.fetchAllMessageIds(query);

        if (messageIds.isEmpty()) {
            return new AttachmentCleanResult(
                    minSizeMb, action, query, 0, 0, 0L, false, dryRun, System.currentTimeMillis() - startTime);
        }

        StorageEstimate estimate = estimateStorageBytes(messageIds);
        int processed = dryRun
                ? 0
                : batchService.batchModifyLabels(messageIds, action.addLabelIds(), action.removeLabelIds());

        return new AttachmentCleanResult(
                minSizeMb,
                action,
                query,
                messageIds.size(),
                processed,
                estimate.bytes(),
                estimate.extrapolated(),
                dryRun,
                System.currentTimeMillis() - startTime
        );
    }

    private StorageEstimate estimateStorageBytes(List<String> messageIds) throws IOException {
        int sampleCount = Math.min(sizeSampleLimit, messageIds.size());
        if (sampleCount == 0) {
            return new StorageEstimate(0L, false);
        }

        long sampledBytes = 0L;
        for (int i = 0; i < sampleCount; i++) {
            Message message = gmailClient.getMessageMinimal(messageIds.get(i));
            if (message != null && message.getSizeEstimate() != null && message.getSizeEstimate() > 0) {
                sampledBytes += message.getSizeEstimate();
            }
        }

        if (messageIds.size() <= sampleCount) {
            return new StorageEstimate(sampledBytes, false);
        }

        long extrapolatedBytes = Math.round(((double) sampledBytes / sampleCount) * messageIds.size());
        return new StorageEstimate(extrapolatedBytes, true);
    }

    private record StorageEstimate(long bytes, boolean extrapolated) {
    }
}
