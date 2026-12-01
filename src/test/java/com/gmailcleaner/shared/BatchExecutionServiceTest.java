package com.gmailcleaner.shared;

import com.google.api.services.gmail.model.BatchModifyMessagesRequest;
import com.google.api.services.gmail.model.ListMessagesResponse;
import com.google.api.services.gmail.model.Message;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class BatchExecutionServiceTest {

    @Mock
    private GmailClient gmailClient;

    private BatchExecutionService service;

    @BeforeEach
    void setUp() {
        service = new BatchExecutionService(gmailClient, 0L);
    }

    @Test
    void fetchAllMessageIds_paginatesAcrossMultiplePages() throws IOException {
        ListMessagesResponse page1 = new ListMessagesResponse()
                .setMessages(List.of(new Message().setId("m1"), new Message().setId("m2")))
                .setNextPageToken("token-2");
        ListMessagesResponse page2 = new ListMessagesResponse()
                .setMessages(List.of(new Message().setId("m3")));

        when(gmailClient.listMessages("is:unread", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(page1);
        when(gmailClient.listMessages("is:unread", BatchExecutionService.MAX_PAGE_SIZE, "token-2"))
                .thenReturn(page2);

        List<String> ids = service.fetchAllMessageIds("is:unread");

        assertEquals(List.of("m1", "m2", "m3"), ids);
        verify(gmailClient).listMessages("is:unread", BatchExecutionService.MAX_PAGE_SIZE, null);
        verify(gmailClient).listMessages("is:unread", BatchExecutionService.MAX_PAGE_SIZE, "token-2");
    }

    @Test
    void fetchAllMessageIds_returnsEmptyListWhenNoMessagesMatch() throws IOException {
        when(gmailClient.listMessages(eq("is:unread"), eq(BatchExecutionService.MAX_PAGE_SIZE), isNull()))
                .thenReturn(new ListMessagesResponse());

        List<String> ids = service.fetchAllMessageIds("is:unread");

        assertTrue(ids.isEmpty());
    }

    @Test
    void batchModifyLabels_splitsLargeListsIntoChunksOf1000() throws IOException, InterruptedException {
        List<String> ids = new ArrayList<>();
        for (int i = 0; i < 1500; i++) {
            ids.add("id-" + i);
        }

        int processed = service.batchModifyLabels(
                ids,
                Collections.emptyList(),
                List.of("UNREAD")
        );

        assertEquals(1500, processed);

        ArgumentCaptor<BatchModifyMessagesRequest> captor =
                ArgumentCaptor.forClass(BatchModifyMessagesRequest.class);
        verify(gmailClient, times(2)).batchModify(captor.capture());

        List<BatchModifyMessagesRequest> calls = captor.getAllValues();
        assertEquals(1000, calls.get(0).getIds().size());
        assertEquals(500, calls.get(1).getIds().size());
        assertEquals(List.of("UNREAD"), calls.get(0).getRemoveLabelIds());
    }

    @Test
    void batchModifyLabels_skipsApiCallWhenListIsEmpty() throws IOException, InterruptedException {
        int processed = service.batchModifyLabels(
                Collections.emptyList(),
                Collections.emptyList(),
                List.of("UNREAD")
        );

        assertEquals(0, processed);
        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void constructor_rejectsNegativePause() {
        assertThrows(IllegalArgumentException.class, () -> new BatchExecutionService(gmailClient, -1L));
    }
}
