package com.gmailcleaner.features.topsenders;

import java.util.List;
import java.util.Locale;
import java.util.Objects;

/**
 * Bulk cleanup actions available for emails from a top sender.
 */
public enum SenderCleanAction {

    MARK_READ("Mark as read", List.of(), List.of("UNREAD")),
    ARCHIVE("Archive (remove from Inbox)", List.of(), List.of("INBOX")),
    TRASH("Move to Trash", List.of("TRASH"), List.of("INBOX"));

    private final String displayName;
    private final List<String> addLabelIds;
    private final List<String> removeLabelIds;

    SenderCleanAction(
            String displayName,
            List<String> addLabelIds,
            List<String> removeLabelIds) {
        this.displayName = displayName;
        this.addLabelIds = addLabelIds;
        this.removeLabelIds = removeLabelIds;
    }

    public String displayName() {
        return displayName;
    }

    public List<String> addLabelIds() {
        return addLabelIds;
    }

    public List<String> removeLabelIds() {
        return removeLabelIds;
    }

    /**
     * Builds the Gmail search query scoping {@code baseQuery} (if any) to {@code senderEmail}.
     */
    public String buildQuery(String senderEmail, String baseQuery) {
        Objects.requireNonNull(senderEmail, "senderEmail must not be null");
        String trimmedEmail = senderEmail.trim().toLowerCase(Locale.ROOT);
        if (trimmedEmail.isEmpty() || TopSendersService.UNKNOWN_SENDER.equals(trimmedEmail)) {
            throw new IllegalArgumentException("senderEmail must be a valid sender address");
        }
        for (int i = 0; i < trimmedEmail.length(); i++) {
            if (Character.isWhitespace(trimmedEmail.charAt(i))) {
                throw new IllegalArgumentException("senderEmail must not contain whitespace");
            }
        }
        String fromClause = "from:" + trimmedEmail;
        if (baseQuery == null || baseQuery.isBlank()) {
            return fromClause;
        }
        return baseQuery.trim() + " " + fromClause;
    }
}
