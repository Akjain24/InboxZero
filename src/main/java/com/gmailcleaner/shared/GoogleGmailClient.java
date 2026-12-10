package com.gmailcleaner.shared;

import com.google.api.services.gmail.Gmail;
import com.google.api.services.gmail.model.BatchDeleteMessagesRequest;
import com.google.api.services.gmail.model.BatchModifyMessagesRequest;
import com.google.api.services.gmail.model.ListMessagesResponse;
import com.google.api.services.gmail.model.Message;

import java.io.IOException;
import java.util.List;
import java.util.Objects;

/**
 * Production {@link GmailClient} backed by Google's official {@link Gmail} SDK.
 */
public class GoogleGmailClient implements GmailClient {

    private static final String USER_ME = "me";
    private final Gmail gmail;

    public GoogleGmailClient(Gmail gmail) {
        this.gmail = Objects.requireNonNull(gmail, "gmail must not be null");
    }

    @Override
    public ListMessagesResponse listMessages(String query, int maxResults, String pageToken) throws IOException {
        Gmail.Users.Messages.List request = gmail.users().messages()
                .list(USER_ME)
                .setQ(query)
                .setMaxResults((long) maxResults);

        if (pageToken != null) {
            request.setPageToken(pageToken);
        }
        return request.execute();
    }

    @Override
    public Message getMessageMetadata(String messageId, List<String> metadataHeaders) throws IOException {
        Gmail.Users.Messages.Get request = gmail.users().messages()
                .get(USER_ME, messageId)
                .setFormat("metadata");

        if (metadataHeaders != null && !metadataHeaders.isEmpty()) {
            request.setMetadataHeaders(metadataHeaders);
        }
        return request.execute();
    }

    @Override
    public Message getMessageMinimal(String messageId) throws IOException {
        return gmail.users().messages()
                .get(USER_ME, messageId)
                .setFormat("minimal")
                .execute();
    }

    @Override
    public void batchModify(BatchModifyMessagesRequest request) throws IOException {
        gmail.users().messages().batchModify(USER_ME, request).execute();
    }

    @Override
    public void batchDelete(BatchDeleteMessagesRequest request) throws IOException {
        gmail.users().messages().batchDelete(USER_ME, request).execute();
    }
}
