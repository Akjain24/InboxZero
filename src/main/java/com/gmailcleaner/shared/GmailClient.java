package com.gmailcleaner.shared;

import com.google.api.services.gmail.model.BatchModifyMessagesRequest;
import com.google.api.services.gmail.model.ListMessagesResponse;

import java.io.IOException;

/**
 * Minimal abstraction over the Gmail API for clean unit testing and future microservice isolation.
 */
public interface GmailClient {

    ListMessagesResponse listMessages(String query, int maxResults, String pageToken) throws IOException;

    void batchModify(BatchModifyMessagesRequest request) throws IOException;
}
