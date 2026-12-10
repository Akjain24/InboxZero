package com.gmailcleaner.features.whitelist;

import com.gmailcleaner.shared.BatchExecutionService;

import java.io.IOException;
import java.util.List;
import java.util.Objects;

/**
 * Day 5 Feature: VIP / Whitelist Shield that protects starred mail, Primary tab,
 * VIP senders, trusted domains, and sensitive subject keywords during bulk cleaning.
 */
public class WhitelistShieldService {

    private final BatchExecutionService batchService;

    public WhitelistShieldService(BatchExecutionService batchService) {
        this.batchService = Objects.requireNonNull(batchService, "batchService must not be null");
    }

    /**
     * Dry-run preview using the action's default query combined with the whitelist shield.
     */
    public WhitelistCleanResult preview(WhitelistConfig config, WhitelistCleanAction action)
            throws IOException, InterruptedException {
        Objects.requireNonNull(action, "action must not be null");
        return execute(action.defaultQuery(), config, action, true);
    }

    /**
     * Dry-run preview using a custom base query combined with the whitelist shield.
     */
    public WhitelistCleanResult preview(String baseQuery, WhitelistConfig config, WhitelistCleanAction action)
            throws IOException, InterruptedException {
        return execute(baseQuery, config, action, true);
    }

    /**
     * Executes the given bulk action using its default query while excluding whitelisted mail.
     */
    public WhitelistCleanResult clean(WhitelistConfig config, WhitelistCleanAction action)
            throws IOException, InterruptedException {
        Objects.requireNonNull(action, "action must not be null");
        return execute(action.defaultQuery(), config, action, false);
    }

    /**
     * Executes the given bulk action on {@code baseQuery} while excluding whitelisted mail.
     */
    public WhitelistCleanResult clean(String baseQuery, WhitelistConfig config, WhitelistCleanAction action)
            throws IOException, InterruptedException {
        return execute(baseQuery, config, action, false);
    }

    /**
     * Finds matching non-protected emails and applies the action unless {@code dryRun} is true.
     */
    public WhitelistCleanResult clean(
            String baseQuery,
            WhitelistConfig config,
            WhitelistCleanAction action,
            boolean dryRun) throws IOException, InterruptedException {
        return execute(baseQuery, config, action, dryRun);
    }

    private WhitelistCleanResult execute(
            String baseQuery,
            WhitelistConfig config,
            WhitelistCleanAction action,
            boolean dryRun) throws IOException, InterruptedException {
        Objects.requireNonNull(config, "config must not be null");
        Objects.requireNonNull(action, "action must not be null");

        long startTime = System.currentTimeMillis();
        String exclusionQuery = config.buildExclusionQuery();
        String effectiveQuery = config.applyTo(baseQuery);

        List<String> messageIds = batchService.fetchAllMessageIds(effectiveQuery);
        if (messageIds.isEmpty() || dryRun) {
            return new WhitelistCleanResult(
                    action,
                    effectiveQuery,
                    exclusionQuery,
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

        return new WhitelistCleanResult(
                action,
                effectiveQuery,
                exclusionQuery,
                messageIds.size(),
                processed,
                false,
                System.currentTimeMillis() - startTime
        );
    }
}
