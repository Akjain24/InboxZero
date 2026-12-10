package com.gmailcleaner.features.agefilter;

import com.gmailcleaner.shared.BatchExecutionService;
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
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class AgeFilterServiceTest {

    @Mock
    private GmailClient gmailClient;

    private AgeFilterService service;

    @BeforeEach
    void setUp() {
        service = new AgeFilterService(new BatchExecutionService(gmailClient, 0L));
    }

    @Test
    void clean_happyPathArchivePaginatesAndRemovesInboxLabel() throws IOException, InterruptedException {
        String expectedQuery = "older_than:90d in:inbox";
        ListMessagesResponse page1 = new ListMessagesResponse()
                .setMessages(List.of(new Message().setId("m1"), new Message().setId("m2")))
                .setNextPageToken("page-2");
        ListMessagesResponse page2 = new ListMessagesResponse()
                .setMessages(List.of(new Message().setId("m3")));

        when(gmailClient.listMessages(expectedQuery, BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(page1);
        when(gmailClient.listMessages(expectedQuery, BatchExecutionService.MAX_PAGE_SIZE, "page-2"))
                .thenReturn(page2);

        AgeCleanResult result = service.clean(90, AgeCleanAction.ARCHIVE);

        assertEquals(90, result.olderThanDays());
        assertEquals(AgeCleanAction.ARCHIVE, result.action());
        assertEquals(expectedQuery, result.query());
        assertEquals(3, result.matchedCount());
        assertEquals(3, result.processedCount());
        assertFalse(result.dryRun());

        ArgumentCaptor<BatchModifyMessagesRequest> captor =
                ArgumentCaptor.forClass(BatchModifyMessagesRequest.class);
        verify(gmailClient).batchModify(captor.capture());
        assertEquals(List.of("m1", "m2", "m3"), captor.getValue().getIds());
        assertNull(captor.getValue().getAddLabelIds());
        assertEquals(List.of("INBOX"), captor.getValue().getRemoveLabelIds());
    }

    @Test
    void clean_markReadRemovesUnreadLabel() throws IOException, InterruptedException {
        String expectedQuery = "older_than:30d is:unread";
        when(gmailClient.listMessages(expectedQuery, BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(new Message().setId("m1"))));

        AgeCleanResult result = service.clean(30, AgeCleanAction.MARK_READ);

        assertEquals(1, result.matchedCount());
        assertEquals(1, result.processedCount());
        assertFalse(result.dryRun());

        ArgumentCaptor<BatchModifyMessagesRequest> captor =
                ArgumentCaptor.forClass(BatchModifyMessagesRequest.class);
        verify(gmailClient).batchModify(captor.capture());
        assertNull(captor.getValue().getAddLabelIds());
        assertEquals(List.of("UNREAD"), captor.getValue().getRemoveLabelIds());
    }

    @Test
    void clean_trashAddsTrashAndRemovesInboxLabel() throws IOException, InterruptedException {
        String expectedQuery = "older_than:365d";
        when(gmailClient.listMessages(expectedQuery, BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(new Message().setId("m1"))));

        AgeCleanResult result = service.clean(365, AgeCleanAction.TRASH);

        assertEquals(expectedQuery, result.query());
        assertEquals(1, result.matchedCount());
        assertEquals(1, result.processedCount());

        ArgumentCaptor<BatchModifyMessagesRequest> captor =
                ArgumentCaptor.forClass(BatchModifyMessagesRequest.class);
        verify(gmailClient).batchModify(captor.capture());
        assertEquals(List.of("TRASH"), captor.getValue().getAddLabelIds());
        assertEquals(List.of("INBOX"), captor.getValue().getRemoveLabelIds());
    }

    @Test
    void clean_emptyResultReturnsZeroAndSkipsBatchModify() throws IOException, InterruptedException {
        when(gmailClient.listMessages("older_than:30d is:unread", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse());

        AgeCleanResult result = service.clean(30, AgeCleanAction.MARK_READ);

        assertEquals(0, result.matchedCount());
        assertEquals(0, result.processedCount());
        assertFalse(result.dryRun());
        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void preview_dryRunCountsMatchesWithoutCallingBatchModify() throws IOException, InterruptedException {
        String expectedQuery = "older_than:180d";
        when(gmailClient.listMessages(expectedQuery, BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(
                        new Message().setId("m1"),
                        new Message().setId("m2")
                )));

        AgeCleanResult result = service.preview(180, AgeCleanAction.TRASH);

        assertEquals(2, result.matchedCount());
        assertEquals(0, result.processedCount());
        assertTrue(result.dryRun());
        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void clean_withDryRunFlagTrueNeverMutates() throws IOException, InterruptedException {
        when(gmailClient.listMessages("older_than:60d in:inbox", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(new Message().setId("m1"))));

        AgeCleanResult result = service.clean(60, AgeCleanAction.ARCHIVE, true);

        assertEquals(1, result.matchedCount());
        assertEquals(0, result.processedCount());
        assertTrue(result.dryRun());
        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void clean_propagates429OnListMessagesWithoutMutating() throws IOException {
        when(gmailClient.listMessages("older_than:30d is:unread", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenThrow(new IOException("429 Too Many Requests"));

        assertThrows(IOException.class, () -> service.clean(30, AgeCleanAction.MARK_READ));
        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void clean_propagates429OnBatchModify() throws IOException {
        when(gmailClient.listMessages("older_than:30d", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(new Message().setId("m1"))));
        doThrow(new IOException("429 Rate Limit Exceeded"))
                .when(gmailClient).batchModify(any());

        assertThrows(IOException.class, () -> service.clean(30, AgeCleanAction.TRASH));
    }

    @Test
    void clean_rejectsInvalidDaysAndNullArguments() {
        assertThrows(IllegalArgumentException.class, () -> service.clean(0, AgeCleanAction.MARK_READ));
        assertThrows(IllegalArgumentException.class, () -> service.clean(-15, AgeCleanAction.ARCHIVE));
        assertThrows(NullPointerException.class, () -> service.clean(30, null));
        assertThrows(NullPointerException.class, () -> new AgeFilterService(null));
    }
}
