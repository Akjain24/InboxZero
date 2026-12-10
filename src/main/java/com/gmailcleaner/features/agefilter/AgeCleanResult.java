package com.gmailcleaner.features.agefilter;

/**
 * Immutable summary of an age-based preview or cleanup run.
 */
public record AgeCleanResult(
        int olderThanDays,
        AgeCleanAction action,
        String query,
        int matchedCount,
        int processedCount,
        boolean dryRun,
        long elapsedMs) {
}
