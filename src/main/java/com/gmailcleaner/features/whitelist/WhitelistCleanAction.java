package com.gmailcleaner.features.whitelist;

import java.util.List;

/**
 * Bulk actions available when cleaning emails protected by {@link WhitelistShieldService}.
 */
public enum WhitelistCleanAction {

    MARK_READ("Mark as read", "is:unread", List.of(), List.of("UNREAD")),
    ARCHIVE("Archive (remove from Inbox)", "in:inbox", List.of(), List.of("INBOX")),
    TRASH("Move to Trash", "in:inbox", List.of("TRASH"), List.of("INBOX"));

    private final String displayName;
    private final String defaultQuery;
    private final List<String> addLabelIds;
    private final List<String> removeLabelIds;

    WhitelistCleanAction(
            String displayName,
            String defaultQuery,
            List<String> addLabelIds,
            List<String> removeLabelIds) {
        this.displayName = displayName;
        this.defaultQuery = defaultQuery;
        this.addLabelIds = addLabelIds;
        this.removeLabelIds = removeLabelIds;
    }

    public String displayName() {
        return displayName;
    }

    public String defaultQuery() {
        return defaultQuery;
    }

    public List<String> addLabelIds() {
        return addLabelIds;
    }

    public List<String> removeLabelIds() {
        return removeLabelIds;
    }
}
