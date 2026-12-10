package com.gmailcleaner.features.trashspam;

import java.util.Locale;

/**
 * Immutable summary returned by {@link TrashSpamService} including estimated storage freed.
 */
public record TrashSpamResult(
        TrashSpamScope scope,
        int matchedCount,
        int deletedCount,
        long estimatedBytesFreed,
        boolean dryRun,
        boolean extrapolated,
        long elapsedMs) {

    /**
     * Formats {@link #estimatedBytesFreed()} as a human-readable size string (B, KB, MB, GB).
     */
    public String formattedStorageFreed() {
        return formatBytes(estimatedBytesFreed);
    }

    static String formatBytes(long bytes) {
        if (bytes < 1024L) {
            return bytes + " B";
        }
        double kb = bytes / 1024.0;
        if (kb < 1024.0) {
            return String.format(Locale.US, "%.1f KB", kb);
        }
        double mb = kb / 1024.0;
        if (mb < 1024.0) {
            return String.format(Locale.US, "%.1f MB", mb);
        }
        return String.format(Locale.US, "%.1f GB", mb / 1024.0);
    }
}
