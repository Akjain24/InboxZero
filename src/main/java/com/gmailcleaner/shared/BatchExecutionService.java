package com.gmailcleaner.shared;

import com.google.api.services.gmail.model.BatchModifyMessagesRequest;
import com.google.api.services.gmail.model.ListMessagesResponse;
import com.google.api.services.gmail.model.Message;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

/**
 * Shared Gmail API helper for paginated ID fetching and rate-limit-safe batch updates.
 */
public class BatchExecutionService {

    /** Gmail batchModify accepts at most 1,000 message IDs per call. */
    public static final int MAX_BATCH_SIZE = 1000;

    /** Gmail messages.list accepts at most 500 results per page. */
    public static final int MAX_PAGE_SIZE = 500;

    private final GmailClient gmailClient;
    private final long pauseBetweenBatchesMs;

    public BatchExecutionService(GmailClient gmailClient) {
        this(gmailClient, 300L);
    }

    public BatchExecutionService(GmailClient gmailClient, long pauseBetweenBatchesMs) {
        this.gmailClient = Objects.requireNonNull(gmailClient, "gmailClient must not be null");
        if (pauseBetweenBatchesMs < 0) {
            throw new IllegalArgumentException("pauseBetweenBatchesMs must be >= 0");
        }
        this.pauseBetweenBatchesMs = pauseBetweenBatchesMs;
    }

    /**
     * Fetches all message IDs matching a Gmail search query across all result pages.
     */
    public List<String> fetchAllMessageIds(String query) throws IOException {
        Objects.requireNonNull(query, "query must not be null");
        List<String> ids = new ArrayList<>();
        String pageToken = null;
        int page = 0;

        System.out.printf("Fetching message IDs for query [%s]...%n", query);

        do {
            page++;
            ListMessagesResponse response = gmailClient.listMessages(query, MAX_PAGE_SIZE, pageToken);
            List<Message> messages = response.getMessages();

            if (messages != null) {
                for (Message message : messages) {
                    ids.add(message.getId());
                }
            }

            System.out.printf("  Page %d -> %,d matching emails found so far...%n", page, ids.size());
            pageToken = response.getNextPageToken();
        } while (pageToken != null);

        return ids;
    }

    /**
     * Applies label additions/removals in chunks of {@link #MAX_BATCH_SIZE}.
     *
     * @return total number of message IDs processed
     */
    public int batchModifyLabels(
            List<String> messageIds,
            List<String> addLabelIds,
            List<String> removeLabelIds) throws IOException, InterruptedException {

        Objects.requireNonNull(messageIds, "messageIds must not be null");
        if (messageIds.isEmpty()) {
            return 0;
        }

        int total = messageIds.size();
        int totalBatches = (int) Math.ceil((double) total / MAX_BATCH_SIZE);

        for (int i = 0; i < total; i += MAX_BATCH_SIZE) {
            int batchNum = (i / MAX_BATCH_SIZE) + 1;
            List<String> chunk = messageIds.subList(i, Math.min(i + MAX_BATCH_SIZE, total));

            System.out.printf("  Batch %d/%d : updating %,d emails... ", batchNum, totalBatches, chunk.size());

            BatchModifyMessagesRequest request = new BatchModifyMessagesRequest().setIds(chunk);
            if (addLabelIds != null && !addLabelIds.isEmpty()) {
                request.setAddLabelIds(addLabelIds);
            }
            if (removeLabelIds != null && !removeLabelIds.isEmpty()) {
                request.setRemoveLabelIds(removeLabelIds);
            }

            gmailClient.batchModify(request);
            System.out.println("done");

            if (i + MAX_BATCH_SIZE < total && pauseBetweenBatchesMs > 0) {
                Thread.sleep(pauseBetweenBatchesMs);
            }
        }

        return total;
    }
}
