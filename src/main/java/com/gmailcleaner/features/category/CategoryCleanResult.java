package com.gmailcleaner.features.category;

/**
 * Immutable summary returned by {@link CategoryCleanerService}.
 */
public record CategoryCleanResult(
        GmailCategory category,
        CategoryCleanAction action,
        String query,
        int matchedCount,
        int processedCount,
        boolean dryRun,
        long elapsedMs
) {
}
