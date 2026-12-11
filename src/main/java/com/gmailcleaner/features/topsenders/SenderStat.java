package com.gmailcleaner.features.topsenders;

/**
 * Aggregated message count for a single sender in {@link TopSendersResult}.
 */
public record SenderStat(String senderEmail, String displayName, int messageCount) {
}
