package com.gmailcleaner.features.whitelist;

/**
 * Immutable summary returned by {@link WhitelistShieldService}.
 */
public record WhitelistCleanResult(
        WhitelistCleanAction action,
        String effectiveQuery,
        String exclusionQuery,
        int matchedCount,
        int processedCount,
        boolean dryRun,
        long elapsedMs) {
}
