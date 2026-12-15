package com.gmailcleaner.features.topsenders;

/**
 * Immutable summary of a preview or bulk cleanup targeting a specific sender.
 */
public record SenderCleanResult(
        String senderEmail,
        SenderCleanAction action,
        String query,
        int matchedCount,
        int processedCount,
        boolean dryRun,
        long elapsedMs) {
}
