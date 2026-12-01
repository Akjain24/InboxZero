package com.gmailcleaner.shared;

/**
 * Immutable summary returned by any InboxZero cleaning feature.
 */
public record CleanResult(int matchedCount, int processedCount, long elapsedMs) {
}
