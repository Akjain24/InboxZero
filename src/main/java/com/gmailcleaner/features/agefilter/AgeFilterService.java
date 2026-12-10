package com.gmailcleaner.features.agefilter;

import com.gmailcleaner.shared.BatchExecutionService;

import java.io.IOException;
import java.util.List;
import java.util.Objects;

/**
 * Day 4 Feature: Age-Based Cleaner that previews or bulk-cleans emails older than X days.
 */
public class AgeFilterService {

    private final BatchExecutionService batchService;

    public AgeFilterService(BatchExecutionService batchService) {
        this.batchService = Objects.requireNonNull(batchService, "batchService must not be null");
    }

    /**
     * Dry-run preview of matching emails older than {@code olderThanDays} days without mutating labels.
     */
    public AgeCleanResult preview(int olderThanDays, AgeCleanAction action)
            throws IOException, InterruptedException {
        return execute(olderThanDays, action, true);
    }

    /**
     * Executes the given bulk action across all matching emails older than {@code olderThanDays} days.
     */
    public AgeCleanResult clean(int olderThanDays, AgeCleanAction action)
            throws IOException, InterruptedException {
        return execute(olderThanDays, action, false);
    }

    /**
     * Finds matching emails older than {@code olderThanDays} days and applies the action unless {@code dryRun} is true.
     */
    public AgeCleanResult clean(int olderThanDays, AgeCleanAction action, boolean dryRun)
            throws IOException, InterruptedException {
        return execute(olderThanDays, action, dryRun);
    }

    private AgeCleanResult execute(int olderThanDays, AgeCleanAction action, boolean dryRun)
            throws IOException, InterruptedException {
        if (olderThanDays <= 0) {
            throw new IllegalArgumentException("olderThanDays must be > 0");
        }
        Objects.requireNonNull(action, "action must not be null");

        long startTime = System.currentTimeMillis();
        String query = action.buildQuery(olderThanDays);
        List<String> messageIds = batchService.fetchAllMessageIds(query);

        if (messageIds.isEmpty() || dryRun) {
            return new AgeCleanResult(
                    olderThanDays,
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

        return new AgeCleanResult(
                olderThanDays,
                action,
                query,
                messageIds.size(),
                processed,
                false,
                System.currentTimeMillis() - startTime
        );
    }
}
