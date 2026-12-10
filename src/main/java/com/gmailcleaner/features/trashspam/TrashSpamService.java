package com.gmailcleaner.features.trashspam;

import com.gmailcleaner.shared.BatchExecutionService;
import com.gmailcleaner.shared.GmailClient;
import com.google.api.services.gmail.model.Message;

import java.io.IOException;
import java.util.List;
import java.util.Objects;

/**
 * Day 2 Feature: Empties Trash and/or Spam with an estimated storage-freed calculation.
 */
public class TrashSpamService {

    public static final int DEFAULT_SIZE_SAMPLE_LIMIT = 100;

    private final BatchExecutionService batchService;
    private final GmailClient gmailClient;
    private final int sizeSampleLimit;

    public TrashSpamService(BatchExecutionService batchService, GmailClient gmailClient) {
        this(batchService, gmailClient, DEFAULT_SIZE_SAMPLE_LIMIT);
    }

    public TrashSpamService(BatchExecutionService batchService, GmailClient gmailClient, int sizeSampleLimit) {
        this.batchService = Objects.requireNonNull(batchService, "batchService must not be null");
        this.gmailClient = Objects.requireNonNull(gmailClient, "gmailClient must not be null");
        if (sizeSampleLimit < 0) {
            throw new IllegalArgumentException("sizeSampleLimit must be >= 0");
        }
        this.sizeSampleLimit = sizeSampleLimit;
    }

    /**
     * Dry-run preview of Trash/Spam messages and estimated storage to be freed without deleting anything.
     */
    public TrashSpamResult preview(TrashSpamScope scope) throws IOException, InterruptedException {
        return execute(scope, true);
    }

    /**
     * Permanently deletes all messages in the given {@link TrashSpamScope}.
     */
    public TrashSpamResult clean(TrashSpamScope scope) throws IOException, InterruptedException {
        return execute(scope, false);
    }

    /**
     * Finds matching Trash/Spam messages, estimates storage freed, and deletes unless {@code dryRun} is true.
     */
    public TrashSpamResult clean(TrashSpamScope scope, boolean dryRun) throws IOException, InterruptedException {
        return execute(scope, dryRun);
    }

    private TrashSpamResult execute(TrashSpamScope scope, boolean dryRun) throws IOException, InterruptedException {
        Objects.requireNonNull(scope, "scope must not be null");
        long startTime = System.currentTimeMillis();

        List<String> messageIds = batchService.fetchAllMessageIds(scope.query());
        if (messageIds.isEmpty()) {
            return new TrashSpamResult(
                    scope,
                    0,
                    0,
                    0L,
                    dryRun,
                    false,
                    System.currentTimeMillis() - startTime
            );
        }

        StorageEstimate estimate = estimateStorageBytes(messageIds);
        int deletedCount = dryRun ? 0 : batchService.batchDeleteMessages(messageIds);

        return new TrashSpamResult(
                scope,
                messageIds.size(),
                deletedCount,
                estimate.bytes(),
                dryRun,
                estimate.extrapolated(),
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
