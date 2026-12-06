package com.gmailcleaner.features.dryrun;

import java.util.List;

/**
 * Immutable summary returned by {@link DryRunService} with total match count and sample previews.
 */
public record DryRunResult(
        String query,
        int matchedCount,
        List<EmailPreview> samples,
        long elapsedMs
) {
}
