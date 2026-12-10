package com.gmailcleaner.features.category;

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
import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class CategoryCleanerServiceTest {

    @Mock
    private GmailClient gmailClient;

    private CategoryCleanerService service;

    @BeforeEach
    void setUp() {
        service = new CategoryCleanerService(new BatchExecutionService(gmailClient, 0L));
    }

    @Test
    void clean_promotionsMarkReadPaginatesAndRemovesUnreadLabel() throws IOException, InterruptedException {
        ListMessagesResponse page1 = new ListMessagesResponse()
                .setMessages(List.of(new Message().setId("p1"), new Message().setId("p2")))
                .setNextPageToken("next-page");
        ListMessagesResponse page2 = new ListMessagesResponse()
                .setMessages(List.of(new Message().setId("p3")));

        when(gmailClient.listMessages("category:promotions is:unread", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(page1);
        when(gmailClient.listMessages("category:promotions is:unread", BatchExecutionService.MAX_PAGE_SIZE, "next-page"))
                .thenReturn(page2);

        CategoryCleanResult result = service.clean(GmailCategory.PROMOTIONS, CategoryCleanAction.MARK_READ);

        assertEquals(GmailCategory.PROMOTIONS, result.category());
        assertEquals(CategoryCleanAction.MARK_READ, result.action());
        assertEquals("category:promotions is:unread", result.query());
        assertEquals(3, result.matchedCount());
        assertEquals(3, result.processedCount());
        assertFalse(result.dryRun());

        ArgumentCaptor<BatchModifyMessagesRequest> captor =
                ArgumentCaptor.forClass(BatchModifyMessagesRequest.class);
        verify(gmailClient).batchModify(captor.capture());
        assertEquals(List.of("p1", "p2", "p3"), captor.getValue().getIds());
        assertNull(captor.getValue().getAddLabelIds());
        assertEquals(List.of("UNREAD"), captor.getValue().getRemoveLabelIds());
    }

    @Test
    void clean_socialArchiveRemovesInboxLabelAcrossBatches() throws IOException, InterruptedException {
        List<Message> messages = new ArrayList<>();
        for (int i = 0; i < 1200; i++) {
            messages.add(new Message().setId("s-" + i));
        }
        when(gmailClient.listMessages("category:social in:inbox", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(messages));

        CategoryCleanResult result = service.clean(GmailCategory.SOCIAL, CategoryCleanAction.ARCHIVE);

        assertEquals(1200, result.matchedCount());
        assertEquals(1200, result.processedCount());

        ArgumentCaptor<BatchModifyMessagesRequest> captor =
                ArgumentCaptor.forClass(BatchModifyMessagesRequest.class);
        verify(gmailClient, times(2)).batchModify(captor.capture());
        assertEquals(1000, captor.getAllValues().get(0).getIds().size());
        assertEquals(200, captor.getAllValues().get(1).getIds().size());
        assertEquals(List.of("INBOX"), captor.getAllValues().get(0).getRemoveLabelIds());
    }

    @Test
    void clean_updatesTrashAddsTrashAndRemovesInbox() throws IOException, InterruptedException {
        when(gmailClient.listMessages("category:updates", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(new Message().setId("u1"))));

        CategoryCleanResult result = service.clean(GmailCategory.UPDATES, CategoryCleanAction.TRASH);

        assertEquals(1, result.matchedCount());
        assertEquals(1, result.processedCount());

        ArgumentCaptor<BatchModifyMessagesRequest> captor =
                ArgumentCaptor.forClass(BatchModifyMessagesRequest.class);
        verify(gmailClient).batchModify(captor.capture());
        assertEquals(List.of("TRASH"), captor.getValue().getAddLabelIds());
        assertEquals(List.of("INBOX"), captor.getValue().getRemoveLabelIds());
    }

    @Test
    void clean_emptyResultSkipsBatchModify() throws IOException, InterruptedException {
        when(gmailClient.listMessages("category:promotions in:inbox", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse());

        CategoryCleanResult result = service.clean(GmailCategory.PROMOTIONS, CategoryCleanAction.ARCHIVE);

        assertEquals(0, result.matchedCount());
        assertEquals(0, result.processedCount());
        assertFalse(result.dryRun());
        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void preview_andDryRunCleanNeverCallBatchModify() throws IOException, InterruptedException {
        when(gmailClient.listMessages("category:promotions is:unread", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(
                        new Message().setId("p1"),
                        new Message().setId("p2")
                )));

        CategoryCleanResult previewResult = service.preview(GmailCategory.PROMOTIONS, CategoryCleanAction.MARK_READ);
        CategoryCleanResult dryRunCleanResult = service.clean(GmailCategory.PROMOTIONS, CategoryCleanAction.MARK_READ, true);

        assertEquals(2, previewResult.matchedCount());
        assertEquals(0, previewResult.processedCount());
        assertTrue(previewResult.dryRun());

        assertEquals(2, dryRunCleanResult.matchedCount());
        assertEquals(0, dryRunCleanResult.processedCount());
        assertTrue(dryRunCleanResult.dryRun());

        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void clean_propagates429OnListMessagesWithoutMutating() throws IOException {
        when(gmailClient.listMessages("category:social is:unread", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenThrow(new IOException("429 Too Many Requests"));

        assertThrows(IOException.class, () -> service.clean(GmailCategory.SOCIAL, CategoryCleanAction.MARK_READ));
        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void clean_propagates429OnBatchModify() throws IOException {
        when(gmailClient.listMessages("category:updates in:inbox", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(new Message().setId("u1"))));
        doThrow(new IOException("429 Rate Limit Exceeded"))
                .when(gmailClient).batchModify(any());

        assertThrows(IOException.class, () -> service.clean(GmailCategory.UPDATES, CategoryCleanAction.ARCHIVE));
    }

    @Test
    void constructorAndMethods_rejectNullArguments() {
        assertThrows(NullPointerException.class, () -> new CategoryCleanerService(null));
        assertThrows(NullPointerException.class, () -> service.clean(null, CategoryCleanAction.MARK_READ));
        assertThrows(NullPointerException.class, () -> service.clean(GmailCategory.PROMOTIONS, null));
    }
}
