package com.gmailcleaner.features.topsenders;

import java.util.List;

/**
 * Immutable leaderboard summary returned by {@link TopSendersService}.
 */
public record TopSendersResult(
        String query,
        int totalMatched,
        int scannedCount,
        List<SenderStat> leaderboard,
        long elapsedMs) {
}
