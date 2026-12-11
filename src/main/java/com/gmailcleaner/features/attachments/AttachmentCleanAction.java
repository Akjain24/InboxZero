package com.gmailcleaner.features.attachments;

import java.util.List;

/**
 * Bulk actions available for heavy attachment emails in {@link AttachmentFinderService}.
 */
public enum AttachmentCleanAction {

    ARCHIVE("Archive (remove from Inbox)", List.of(), List.of("INBOX")),
    TRASH("Move to Trash", List.of("TRASH"), List.of("INBOX"));

    private final String displayName;
    private final List<String> addLabelIds;
    private final List<String> removeLabelIds;

    AttachmentCleanAction(String displayName, List<String> addLabelIds, List<String> removeLabelIds) {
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
}
