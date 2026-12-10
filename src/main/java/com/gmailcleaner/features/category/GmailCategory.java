package com.gmailcleaner.features.category;

/**
 * Gmail inbox categories supported by the Day 3 Category Bulk Cleaner.
 */
public enum GmailCategory {

    PROMOTIONS("Promotions", "category:promotions"),
    SOCIAL("Social", "category:social"),
    UPDATES("Updates", "category:updates");

    private final String displayName;
    private final String query;

    GmailCategory(String displayName, String query) {
        this.displayName = displayName;
        this.query = query;
    }

    public String displayName() {
        return displayName;
    }

    public String query() {
        return query;
    }
}
