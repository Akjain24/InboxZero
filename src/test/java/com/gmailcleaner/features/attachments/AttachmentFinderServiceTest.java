package com.gmailcleaner.features.attachments;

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
class AttachmentFinderServiceTest {

    @Mock
    private GmailClient gmailClient;

    private AttachmentFinderService service;

    @BeforeEach
    void setUp() {
        service = new AttachmentFinderService(new BatchExecutionService(gmailClient, 0L), gmailClient);
    }

    @Test
    void clean_happyPathPaginatesEstimatesStorageAndTrashes() throws IOException, InterruptedException {
        ListMessagesResponse page1 = new ListMessagesResponse()
                .setMessages(List.of(new Message().setId("a1"), new Message().setId("a2")))
                .setNextPageToken("page-2");
        ListMessagesResponse page2 = new ListMessagesResponse()
                .setMessages(List.of(new Message().setId("a3")));

        when(gmailClient.listMessages("larger:5M", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(page1);
        when(gmailClient.listMessages("larger:5M", BatchExecutionService.MAX_PAGE_SIZE, "page-2"))
                .thenReturn(page2);
        when(gmailClient.getMessageMinimal("a1")).thenReturn(new Message().setId("a1").setSizeEstimate(6_000_000));
        when(gmailClient.getMessageMinimal("a2")).thenReturn(new Message().setId("a2").setSizeEstimate(7_000_000));
        when(gmailClient.getMessageMinimal("a3")).thenReturn(new Message().setId("a3").setSizeEstimate(8_000_000));

        AttachmentCleanResult result = service.clean(5, AttachmentCleanAction.TRASH);

        assertEquals(5, result.minSizeMb());
        assertEquals("larger:5M", result.query());
        assertEquals(3, result.matchedCount());
        assertEquals(3, result.processedCount());
        assertEquals(21_000_000L, result.estimatedBytes());
        assertFalse(result.extrapolated());
        assertFalse(result.dryRun());

        ArgumentCaptor<BatchModifyMessagesRequest> captor =
                ArgumentCaptor.forClass(BatchModifyMessagesRequest.class);
        verify(gmailClient).batchModify(captor.capture());
        assertEquals(List.of("a1", "a2", "a3"), captor.getValue().getIds());
        assertEquals(List.of("TRASH"), captor.getValue().getAddLabelIds());
        assertEquals(List.of("INBOX"), captor.getValue().getRemoveLabelIds());
    }

    @Test
    void clean_archiveRemovesInboxLabelAndExtrapolatesWhenOverSampleLimit() throws IOException, InterruptedException {
        AttachmentFinderService smallSampleService =
                new AttachmentFinderService(new BatchExecutionService(gmailClient, 0L), gmailClient, 1);

        when(gmailClient.listMessages("larger:10M", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(
                        new Message().setId("a1"),
                        new Message().setId("a2"))));
        when(gmailClient.getMessageMinimal("a1")).thenReturn(new Message().setId("a1").setSizeEstimate(10_485_760));

        AttachmentCleanResult result = smallSampleService.clean(10, AttachmentCleanAction.ARCHIVE);

        assertEquals(20_971_520L, result.estimatedBytes());
        assertTrue(result.extrapolated());
        assertEquals("20.0 MB", result.formattedEstimatedStorage());

        ArgumentCaptor<BatchModifyMessagesRequest> captor =
                ArgumentCaptor.forClass(BatchModifyMessagesRequest.class);
        verify(gmailClient).batchModify(captor.capture());
        assertNull(captor.getValue().getAddLabelIds());
        assertEquals(List.of("INBOX"), captor.getValue().getRemoveLabelIds());
    }

    @Test
    void clean_emptyResultReturnsZeroAndSkipsBatchModify() throws IOException, InterruptedException {
        when(gmailClient.listMessages("larger:5M", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse());

        AttachmentCleanResult result = service.clean(5, AttachmentCleanAction.TRASH);

        assertEquals(0, result.matchedCount());
        assertEquals(0, result.processedCount());
        assertEquals(0L, result.estimatedBytes());
        verify(gmailClient, never()).getMessageMinimal(any());
        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void preview_dryRunEstimatesStorageWithoutCallingBatchModify() throws IOException, InterruptedException {
        when(gmailClient.listMessages("larger:5M", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(
                        new Message().setId("a1"),
                        new Message().setId("a2"))));
        when(gmailClient.getMessageMinimal("a1")).thenReturn(new Message().setId("a1").setSizeEstimate(5_242_880));
        when(gmailClient.getMessageMinimal("a2")).thenReturn(new Message().setId("a2").setSizeEstimate(5_242_880));

        AttachmentCleanResult result = service.preview(5, AttachmentCleanAction.TRASH);

        assertEquals(2, result.matchedCount());
        assertEquals(0, result.processedCount());
        assertEquals(10_485_760L, result.estimatedBytes());
        assertTrue(result.dryRun());
        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void clean_withDryRunFlagTrueNeverMutates() throws IOException, InterruptedException {
        when(gmailClient.listMessages("larger:5M", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(new Message().setId("a1"))));
        when(gmailClient.getMessageMinimal("a1")).thenReturn(new Message().setId("a1").setSizeEstimate(5_242_880));

        AttachmentCleanResult result = service.clean(5, AttachmentCleanAction.ARCHIVE, true);

        assertEquals(1, result.matchedCount());
        assertEquals(0, result.processedCount());
        assertTrue(result.dryRun());
        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void clean_propagates429OnListMessagesAndBatchModify() throws IOException {
        when(gmailClient.listMessages("larger:5M", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenThrow(new IOException("429 Too Many Requests"));

        assertThrows(IOException.class, () -> service.clean(5, AttachmentCleanAction.TRASH));
        verify(gmailClient, never()).batchModify(any());

        when(gmailClient.listMessages("larger:8M", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(new Message().setId("a1"))));
        when(gmailClient.getMessageMinimal("a1")).thenReturn(new Message().setId("a1").setSizeEstimate(9_000_000));
        doThrow(new IOException("429 Rate Limit Exceeded")).when(gmailClient).batchModify(any());

        assertThrows(IOException.class, () -> service.clean(8, AttachmentCleanAction.TRASH));
    }

    @Test
    void clean_rejectsInvalidArguments() {
        assertThrows(IllegalArgumentException.class, () -> service.clean(0, AttachmentCleanAction.TRASH));
        assertThrows(IllegalArgumentException.class, () -> service.clean(-3, AttachmentCleanAction.ARCHIVE));
        assertThrows(NullPointerException.class, () -> service.clean(5, null));
        assertThrows(IllegalArgumentException.class,
                () -> new AttachmentFinderService(new BatchExecutionService(gmailClient, 0L), gmailClient, -1));
    }
}
