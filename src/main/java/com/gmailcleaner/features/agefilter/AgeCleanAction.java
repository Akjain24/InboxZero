package com.gmailcleaner.features.agefilter;

import java.util.List;

/**
 * Bulk actions available when cleaning emails older than a given number of days.
 */
public enum AgeCleanAction {

    MARK_READ("Mark as read", "is:unread", List.of(), List.of("UNREAD")),
    ARCHIVE("Archive (remove from Inbox)", "in:inbox", List.of(), List.of("INBOX")),
    TRASH("Move to Trash", "", List.of("TRASH"), List.of("INBOX"));

    private final String displayName;
    private final String queryQualifier;
    private final List<String> addLabelIds;
    private final List<String> removeLabelIds;

    AgeCleanAction(
            String displayName,
            String queryQualifier,
            List<String> addLabelIds,
            List<String> removeLabelIds) {
        this.displayName = displayName;
        this.queryQualifier = queryQualifier;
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
     * Builds the Gmail search query for emails older than {@code olderThanDays} days.
     */
    public String buildQuery(int olderThanDays) {
        if (olderThanDays <= 0) {
            throw new IllegalArgumentException("olderThanDays must be > 0");
        }
        String ageClause = "older_than:" + olderThanDays + "d";
        return queryQualifier.isEmpty() ? ageClause : ageClause + " " + queryQualifier;
    }
}
