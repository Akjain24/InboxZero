package com.gmailcleaner.features.attachments;

import java.util.Locale;

/**
 * Immutable summary returned by {@link AttachmentFinderService}.
 */
public record AttachmentCleanResult(
        int minSizeMb,
        AttachmentCleanAction action,
        String query,
        int matchedCount,
        int processedCount,
        long estimatedBytes,
        boolean extrapolated,
        boolean dryRun,
        long elapsedMs) {

    public String formattedEstimatedStorage() {
        if (estimatedBytes >= 1024L * 1024L * 1024L) {
            return String.format(Locale.US, "%.2f GB", estimatedBytes / (1024.0 * 1024.0 * 1024.0));
        }
        if (estimatedBytes >= 1024L * 1024L) {
            return String.format(Locale.US, "%.1f MB", estimatedBytes / (1024.0 * 1024.0));
        }
        if (estimatedBytes >= 1024L) {
            return String.format(Locale.US, "%.1f KB", estimatedBytes / 1024.0);
        }
        return estimatedBytes + " B";
    }
}
