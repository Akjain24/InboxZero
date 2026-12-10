package com.gmailcleaner.features.category;

import java.util.List;
import java.util.Objects;

/**
 * Bulk actions available when cleaning a Gmail category.
 */
public enum CategoryCleanAction {

    MARK_READ("Mark as read", "is:unread", List.of(), List.of("UNREAD")),
    ARCHIVE("Archive (remove from Inbox)", "in:inbox", List.of(), List.of("INBOX")),
    TRASH("Move to Trash", "", List.of("TRASH"), List.of("INBOX"));

    private final String displayName;
    private final String queryQualifier;
    private final List<String> addLabelIds;
    private final List<String> removeLabelIds;

    CategoryCleanAction(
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

    public String buildQuery(GmailCategory category) {
        Objects.requireNonNull(category, "category must not be null");
        return queryQualifier.isEmpty()
                ? category.query()
                : category.query() + " " + queryQualifier;
    }
}
