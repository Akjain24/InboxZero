package com.gmailcleaner.features.dryrun;

/**
 * Lightweight preview metadata for a single matched Gmail message.
 */
public record EmailPreview(
        String id,
        String from,
        String subject,
        String date,
        String snippet
) {
}
