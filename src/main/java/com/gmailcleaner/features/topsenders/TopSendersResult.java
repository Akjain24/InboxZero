package com.gmailcleaner.features.topsenders;

import java.util.List;

/**
 * Immutable leaderboard summary returned by {@link TopSendersService#analyze}.
 */
public record TopSendersResult(
        String query,
        int matchedCount,
        int scannedCount,
        List<SenderStat> topSenders,
        long elapsedMs) {
}
