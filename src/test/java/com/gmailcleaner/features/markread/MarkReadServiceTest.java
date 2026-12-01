package com.gmailcleaner.features.markread;

import com.gmailcleaner.shared.BatchExecutionService;
import com.gmailcleaner.shared.CleanResult;
import com.gmailcleaner.shared.GmailClient;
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
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class MarkReadServiceTest {

    @Mock
    private GmailClient gmailClient;

    private MarkReadService service;

    @BeforeEach
    void setUp() {
        service = new MarkReadService(new BatchExecutionService(gmailClient, 0L));
    }

    @Test
    void markAllUnreadAsRead_marksFetchedIdsAndReturnsSummary() throws IOException, InterruptedException {
        ListMessagesResponse response = new ListMessagesResponse()
                .setMessages(List.of(
                        new Message().setId("id-1"),
                        new Message().setId("id-2"),
                        new Message().setId("id-3")
                ));
        when(gmailClient.listMessages(MarkReadService.UNREAD_QUERY, BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(response);

        CleanResult result = service.markAllUnreadAsRead();

        assertEquals(3, result.matchedCount());
        assertEquals(3, result.processedCount());

        ArgumentCaptor<BatchModifyMessagesRequest> captor =
                ArgumentCaptor.forClass(BatchModifyMessagesRequest.class);
        verify(gmailClient).batchModify(captor.capture());
        assertEquals(List.of("id-1", "id-2", "id-3"), captor.getValue().getIds());
        assertEquals(List.of(MarkReadService.UNREAD_LABEL), captor.getValue().getRemoveLabelIds());
    }

    @Test
    void markAllUnreadAsRead_skipsBatchModifyWhenInboxIsClean() throws IOException, InterruptedException {
        when(gmailClient.listMessages(MarkReadService.UNREAD_QUERY, BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse());

        CleanResult result = service.markAllUnreadAsRead();

        assertEquals(0, result.matchedCount());
        assertEquals(0, result.processedCount());
        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void markAllUnreadAsRead_propagatesGmailApiFailure() throws IOException {
        when(gmailClient.listMessages(MarkReadService.UNREAD_QUERY, BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenThrow(new IOException("429 Too Many Requests"));

        assertThrows(IOException.class, service::markAllUnreadAsRead);
    }
}
