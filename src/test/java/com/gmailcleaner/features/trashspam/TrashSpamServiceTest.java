package com.gmailcleaner.features.trashspam;

import com.gmailcleaner.shared.BatchExecutionService;
import com.gmailcleaner.shared.GmailClient;
import com.google.api.services.gmail.model.BatchDeleteMessagesRequest;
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
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class TrashSpamServiceTest {

    @Mock
    private GmailClient gmailClient;

    private TrashSpamService service;

    @BeforeEach
    void setUp() {
        service = new TrashSpamService(new BatchExecutionService(gmailClient, 0L), gmailClient);
    }

    @Test
    void clean_happyPathPaginatesEstimatesStorageAndDeletesInBatch() throws IOException, InterruptedException {
        ListMessagesResponse page1 = new ListMessagesResponse()
                .setMessages(List.of(new Message().setId("t1"), new Message().setId("t2")))
                .setNextPageToken("next-2");
        ListMessagesResponse page2 = new ListMessagesResponse()
                .setMessages(List.of(new Message().setId("s1")));

        when(gmailClient.listMessages(TrashSpamScope.BOTH.query(), BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(page1);
        when(gmailClient.listMessages(TrashSpamScope.BOTH.query(), BatchExecutionService.MAX_PAGE_SIZE, "next-2"))
                .thenReturn(page2);

        when(gmailClient.getMessageMinimal("t1")).thenReturn(new Message().setId("t1").setSizeEstimate(1024));
        when(gmailClient.getMessageMinimal("t2")).thenReturn(new Message().setId("t2").setSizeEstimate(2048));
        when(gmailClient.getMessageMinimal("s1")).thenReturn(new Message().setId("s1").setSizeEstimate(512));

        TrashSpamResult result = service.clean(TrashSpamScope.BOTH);

        assertEquals(TrashSpamScope.BOTH, result.scope());
        assertEquals(3, result.matchedCount());
        assertEquals(3, result.deletedCount());
        assertEquals(3584L, result.estimatedBytesFreed());
        assertEquals("3.5 KB", result.formattedStorageFreed());
        assertFalse(result.dryRun());
        assertFalse(result.extrapolated());

        ArgumentCaptor<BatchDeleteMessagesRequest> captor =
                ArgumentCaptor.forClass(BatchDeleteMessagesRequest.class);
        verify(gmailClient).batchDelete(captor.capture());
        assertEquals(List.of("t1", "t2", "s1"), captor.getValue().getIds());
        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void clean_extrapolatesStorageWhenMessagesExceedSampleLimit() throws IOException, InterruptedException {
        TrashSpamService sampledService =
                new TrashSpamService(new BatchExecutionService(gmailClient, 0L), gmailClient, 2);

        when(gmailClient.listMessages(TrashSpamScope.SPAM.query(), BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(
                        new Message().setId("s1"),
                        new Message().setId("s2"),
                        new Message().setId("s3"),
                        new Message().setId("s4")
                )));
        when(gmailClient.getMessageMinimal("s1")).thenReturn(new Message().setId("s1").setSizeEstimate(1_000_000));
        when(gmailClient.getMessageMinimal("s2")).thenReturn(new Message().setId("s2").setSizeEstimate(2_000_000));

        TrashSpamResult result = sampledService.clean(TrashSpamScope.SPAM);

        assertEquals(4, result.matchedCount());
        assertEquals(4, result.deletedCount());
        assertEquals(6_000_000L, result.estimatedBytesFreed());
        assertTrue(result.extrapolated());
        verify(gmailClient, times(2)).getMessageMinimal(anyString());
    }

    @Test
    void clean_emptyResultSkipsSizeEstimationAndBatchDelete() throws IOException, InterruptedException {
        when(gmailClient.listMessages(TrashSpamScope.TRASH.query(), BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse());

        TrashSpamResult result = service.clean(TrashSpamScope.TRASH);

        assertEquals(0, result.matchedCount());
        assertEquals(0, result.deletedCount());
        assertEquals(0L, result.estimatedBytesFreed());
        assertEquals("0 B", result.formattedStorageFreed());
        verify(gmailClient, never()).getMessageMinimal(anyString());
        verify(gmailClient, never()).batchDelete(any());
    }

    @Test
    void preview_dryRunEstimatesStorageWithoutCallingBatchDelete() throws IOException, InterruptedException {
        when(gmailClient.listMessages(TrashSpamScope.BOTH.query(), BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(
                        new Message().setId("t1"),
                        new Message().setId("s1")
                )));
        when(gmailClient.getMessageMinimal("t1")).thenReturn(new Message().setId("t1").setSizeEstimate(1_048_576));
        when(gmailClient.getMessageMinimal("s1")).thenReturn(new Message().setId("s1").setSizeEstimate(1_048_576));

        TrashSpamResult result = service.preview(TrashSpamScope.BOTH);

        assertTrue(result.dryRun());
        assertEquals(2, result.matchedCount());
        assertEquals(0, result.deletedCount());
        assertEquals(2_097_152L, result.estimatedBytesFreed());
        assertEquals("2.0 MB", result.formattedStorageFreed());
        verify(gmailClient, never()).batchDelete(any());
        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void clean_retriesOnTransient429AndSucceeds() throws IOException, InterruptedException {
        when(gmailClient.listMessages(TrashSpamScope.TRASH.query(), BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(new Message().setId("t1"))));
        when(gmailClient.getMessageMinimal("t1")).thenReturn(new Message().setId("t1").setSizeEstimate(500));
        doThrow(new IOException("429 Too Many Requests"))
                .doNothing()
                .when(gmailClient).batchDelete(any());

        TrashSpamResult result = service.clean(TrashSpamScope.TRASH);

        assertEquals(1, result.deletedCount());
        verify(gmailClient, times(2)).batchDelete(any());
    }

    @Test
    void clean_propagates429WhenListMessagesFailsWithoutDeleting() throws IOException {
        when(gmailClient.listMessages(TrashSpamScope.BOTH.query(), BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenThrow(new IOException("429 Rate Limit Exceeded"));

        assertThrows(IOException.class, () -> service.clean(TrashSpamScope.BOTH));
        verify(gmailClient, never()).batchDelete(any());
    }

    @Test
    void validationAndFormatting_handlesEdgeCases() {
        assertThrows(NullPointerException.class, () -> service.clean(null));
        assertThrows(IllegalArgumentException.class,
                () -> new TrashSpamService(new BatchExecutionService(gmailClient, 0L), gmailClient, -1));
        assertEquals("512 B", TrashSpamResult.formatBytes(512L));
        assertEquals("1.5 GB", TrashSpamResult.formatBytes(1_610_612_736L));
    }
}
