package com.gmailcleaner.features.topsenders;

/**
 * Aggregated message count and share for a single sender in the leaderboard.
 */
public record SenderStat(
        String email,
        String displayName,
        int count,
        double sharePercent) {

    /**
     * Formats the sender as {@code Display Name <email>} when a display name is present,
     * otherwise just {@code email}.
     */
    public String formattedSender() {
        if (displayName == null || displayName.isBlank() || displayName.equalsIgnoreCase(email)) {
            return email;
        }
        return displayName + " <" + email + ">";
    }
}
