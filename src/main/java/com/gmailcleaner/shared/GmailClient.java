package com.gmailcleaner.shared;

import com.google.api.services.gmail.model.BatchDeleteMessagesRequest;
import com.google.api.services.gmail.model.BatchModifyMessagesRequest;
import com.google.api.services.gmail.model.ListMessagesResponse;
import com.google.api.services.gmail.model.Message;

import java.io.IOException;
import java.util.List;

/**
 * Minimal abstraction over the Gmail API for clean unit testing and future microservice isolation.
 */
public interface GmailClient {

    ListMessagesResponse listMessages(String query, int maxResults, String pageToken) throws IOException;

    Message getMessageMetadata(String messageId, List<String> metadataHeaders) throws IOException;

    Message getMessageMinimal(String messageId) throws IOException;

    void batchModify(BatchModifyMessagesRequest request) throws IOException;

    void batchDelete(BatchDeleteMessagesRequest request) throws IOException;
}
