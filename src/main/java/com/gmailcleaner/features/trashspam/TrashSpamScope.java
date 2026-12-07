package com.gmailcleaner.features.trashspam;

/**
 * Target Gmail folders for Day 2 Trash &amp; Spam permanent cleanup.
 */
public enum TrashSpamScope {

    TRASH("in:trash", "Trash"),
    SPAM("in:spam", "Spam"),
    BOTH("in:trash OR in:spam", "Trash & Spam");

    private final String query;
    private final String displayName;

    TrashSpamScope(String query, String displayName) {
        this.query = query;
        this.displayName = displayName;
    }

    public String query() {
        return query;
    }

    public String displayName() {
        return displayName;
    }
}
