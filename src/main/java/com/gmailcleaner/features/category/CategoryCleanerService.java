package com.gmailcleaner.features.category;

import com.gmailcleaner.shared.BatchExecutionService;

import java.io.IOException;
import java.util.List;
import java.util.Objects;

/**
 * Day 3 Feature: Bulk cleans Gmail categories (Promotions, Social, Updates)
 * via mark-as-read, archive, or move-to-trash label operations.
 */
public class CategoryCleanerService {

    private final BatchExecutionService batchService;

    public CategoryCleanerService(BatchExecutionService batchService) {
        this.batchService = Objects.requireNonNull(batchService, "batchService must not be null");
    }

    /**
     * Dry-run preview of matching emails in a category without modifying any labels.
     */
    public CategoryCleanResult preview(GmailCategory category, CategoryCleanAction action)
            throws IOException, InterruptedException {
        return execute(category, action, true);
    }

    /**
     * Executes the given bulk action across all matching emails in the category.
     */
    public CategoryCleanResult clean(GmailCategory category, CategoryCleanAction action)
            throws IOException, InterruptedException {
        return execute(category, action, false);
    }

    /**
     * Finds matching category emails and applies the action unless {@code dryRun} is true.
     */
    public CategoryCleanResult clean(GmailCategory category, CategoryCleanAction action, boolean dryRun)
            throws IOException, InterruptedException {
        return execute(category, action, dryRun);
    }

    private CategoryCleanResult execute(GmailCategory category, CategoryCleanAction action, boolean dryRun)
            throws IOException, InterruptedException {
        Objects.requireNonNull(category, "category must not be null");
        Objects.requireNonNull(action, "action must not be null");

        long startTime = System.currentTimeMillis();
        String query = action.buildQuery(category);
        List<String> messageIds = batchService.fetchAllMessageIds(query);

        if (messageIds.isEmpty() || dryRun) {
            return new CategoryCleanResult(
                    category,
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

        return new CategoryCleanResult(
                category,
                action,
                query,
                messageIds.size(),
                processed,
                false,
                System.currentTimeMillis() - startTime
        );
    }
}
