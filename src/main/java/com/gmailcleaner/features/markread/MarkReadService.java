package com.gmailcleaner.features.markread;

import com.gmailcleaner.shared.BatchExecutionService;
import com.gmailcleaner.shared.CleanResult;

import java.io.IOException;
import java.util.Collections;
import java.util.List;
import java.util.Objects;

/**
 * V1 Feature: Marks all unread Gmail messages as read in bulk batches.
 */
public class MarkReadService {

    static final String UNREAD_QUERY = "is:unread";
    static final String UNREAD_LABEL = "UNREAD";

    private final BatchExecutionService batchService;

    public MarkReadService(BatchExecutionService batchService) {
        this.batchService = Objects.requireNonNull(batchService, "batchService must not be null");
    }

    /**
     * Finds all unread messages and removes the UNREAD label.
     */
    public CleanResult markAllUnreadAsRead() throws IOException, InterruptedException {
        long startTime = System.currentTimeMillis();

        List<String> unreadIds = batchService.fetchAllMessageIds(UNREAD_QUERY);
        if (unreadIds.isEmpty()) {
            return new CleanResult(0, 0, System.currentTimeMillis() - startTime);
        }

        int processed = batchService.batchModifyLabels(
                unreadIds,
                Collections.emptyList(),
                Collections.singletonList(UNREAD_LABEL)
        );

        return new CleanResult(unreadIds.size(), processed, System.currentTimeMillis() - startTime);
    }
}
