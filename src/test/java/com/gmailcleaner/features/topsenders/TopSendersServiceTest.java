package com.gmailcleaner.features.topsenders;

import com.gmailcleaner.shared.BatchExecutionService;
import com.gmailcleaner.shared.GmailClient;
import com.google.api.services.gmail.model.BatchModifyMessagesRequest;
import com.google.api.services.gmail.model.ListMessagesResponse;
import com.google.api.services.gmail.model.Message;
import com.google.api.services.gmail.model.MessagePart;
import com.google.api.services.gmail.model.MessagePartHeader;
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
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class TopSendersServiceTest {

    @Mock
    private GmailClient gmailClient;

    private TopSendersService service;

    @BeforeEach
    void setUp() {
        service = new TopSendersService(new BatchExecutionService(gmailClient, 0L), gmailClient);
    }

    @Test
    void analyze_happyPathPaginatesAggregatesRanksAndRespectsLimitsWithoutMutating() throws IOException {
        ListMessagesResponse page1 = new ListMessagesResponse()
                .setMessages(List.of(
                        new Message().setId("m1"),
                        new Message().setId("m2"),
                        new Message().setId("m3")
                ))
                .setNextPageToken("page-2");
        ListMessagesResponse page2 = new ListMessagesResponse()
                .setMessages(List.of(
                        new Message().setId("m4"),
                        new Message().setId("m5")
                ));

        when(gmailClient.listMessages("is:unread", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(page1);
        when(gmailClient.listMessages("is:unread", BatchExecutionService.MAX_PAGE_SIZE, "page-2"))
                .thenReturn(page2);

        when(gmailClient.getMessageMetadata("m1", TopSendersService.SENDER_HEADERS))
                .thenReturn(messageWithFrom("m1", "SpamCo <deals@spamco.com>"));
        when(gmailClient.getMessageMetadata("m2", TopSendersService.SENDER_HEADERS))
                .thenReturn(messageWithFrom("m2", "Deals@SpamCo.com"));
        when(gmailClient.getMessageMetadata("m3", TopSendersService.SENDER_HEADERS))
                .thenReturn(messageWithFrom("m3", "\"Daily Digest\" <news@digest.org>"));
        when(gmailClient.getMessageMetadata("m4", TopSendersService.SENDER_HEADERS))
                .thenReturn(messageWithFrom("m4", "alerts@bank.com"));

        TopSendersResult result = service.analyze("is:unread", 4, 2);

        assertEquals("is:unread", result.query());
        assertEquals(5, result.matchedCount());
        assertEquals(4, result.scannedCount());
        assertEquals(2, result.topSenders().size());

        SenderStat first = result.topSenders().get(0);
        assertEquals("deals@spamco.com", first.email());
        assertEquals("SpamCo", first.displayName());
        assertEquals(2, first.count());
        assertEquals(50.0, first.sharePercent(), 0.01);
        assertEquals("SpamCo <deals@spamco.com>", first.formattedSender());

        SenderStat second = result.topSenders().get(1);
        assertEquals("alerts@bank.com", second.email());
        assertEquals(1, second.count());
        assertEquals(25.0, second.sharePercent(), 0.01);
        assertEquals("alerts@bank.com", second.formattedSender());

        verify(gmailClient, times(4)).getMessageMetadata(anyString(), anyList());
        verify(gmailClient, never()).getMessageMetadata("m5", TopSendersService.SENDER_HEADERS);
        verify(gmailClient, never()).batchModify(any());
        verify(gmailClient, never()).batchDelete(any());
    }

    @Test
    void analyze_emptyResultReturnsZeroAndSkipsMetadataAndMutations() throws IOException {
        when(gmailClient.listMessages("category:promotions", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse());

        TopSendersResult result = service.analyze("category:promotions");

        assertEquals("category:promotions", result.query());
        assertEquals(0, result.matchedCount());
        assertEquals(0, result.scannedCount());
        assertTrue(result.topSenders().isEmpty());
        verify(gmailClient, never()).getMessageMetadata(anyString(), anyList());
        verify(gmailClient, never()).batchModify(any());
        verify(gmailClient, never()).batchDelete(any());
    }

    @Test
    void analyze_handlesMissingAndMalformedFromHeadersGracefully() throws IOException {
        when(gmailClient.listMessages("in:inbox", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(
                        new Message().setId("m1"),
                        new Message().setId("m2"),
                        new Message().setId("m3")
                )));
        when(gmailClient.getMessageMetadata("m1", TopSendersService.SENDER_HEADERS))
                .thenReturn(new Message().setId("m1"));
        when(gmailClient.getMessageMetadata("m2", TopSendersService.SENDER_HEADERS))
                .thenReturn(messageWithFrom("m2", "   "));
        when(gmailClient.getMessageMetadata("m3", TopSendersService.SENDER_HEADERS))
                .thenReturn(messageWithFrom("m3", "<bot@example.com>"));

        TopSendersResult result = service.analyze("in:inbox");

        assertEquals(2, result.topSenders().size());
        assertEquals(TopSendersService.UNKNOWN_SENDER, result.topSenders().get(0).email());
        assertEquals(2, result.topSenders().get(0).count());
        assertEquals("bot@example.com", result.topSenders().get(1).email());
        assertEquals(1, result.topSenders().get(1).count());
    }

    @Test
    void analyze_retriesTransient429OnListAndPropagates429OnMetadataWithoutMutating() throws IOException {
        when(gmailClient.listMessages("is:unread", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenThrow(new IOException("429 Too Many Requests"))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(new Message().setId("m1"))));
        when(gmailClient.getMessageMetadata("m1", TopSendersService.SENDER_HEADERS))
                .thenThrow(new IOException("429 Rate Limit Exceeded"));

        assertThrows(IOException.class, () -> service.analyze("is:unread"));
        verify(gmailClient, times(2)).listMessages("is:unread", BatchExecutionService.MAX_PAGE_SIZE, null);
        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void cleanSender_happyPathPaginatesAndAppliesLabelUpdate() throws IOException, InterruptedException {
        String expectedQuery = "is:unread from:deals@spamco.com";
        when(gmailClient.listMessages(expectedQuery, BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse()
                        .setMessages(List.of(new Message().setId("m1"), new Message().setId("m2")))
                        .setNextPageToken("p2"));
        when(gmailClient.listMessages(expectedQuery, BatchExecutionService.MAX_PAGE_SIZE, "p2"))
                .thenReturn(new ListMessagesResponse()
                        .setMessages(List.of(new Message().setId("m3"))));

        SenderCleanResult result = service.cleanSender("Deals@SpamCo.com", "is:unread", SenderCleanAction.TRASH);

        assertEquals("deals@spamco.com", result.senderEmail());
        assertEquals(SenderCleanAction.TRASH, result.action());
        assertEquals(expectedQuery, result.query());
        assertEquals(3, result.matchedCount());
        assertEquals(3, result.processedCount());
        assertFalse(result.dryRun());

        ArgumentCaptor<BatchModifyMessagesRequest> captor =
                ArgumentCaptor.forClass(BatchModifyMessagesRequest.class);
        verify(gmailClient).batchModify(captor.capture());
        assertEquals(List.of("m1", "m2", "m3"), captor.getValue().getIds());
        assertEquals(List.of("TRASH"), captor.getValue().getAddLabelIds());
        assertEquals(List.of("INBOX"), captor.getValue().getRemoveLabelIds());
    }

    @Test
    void cleanSender_emptyResultReturnsZeroAndSkipsBatchModify() throws IOException, InterruptedException {
        when(gmailClient.listMessages("from:nobody@example.com", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse());

        SenderCleanResult result = service.cleanSender("nobody@example.com", null, SenderCleanAction.ARCHIVE);

        assertEquals(0, result.matchedCount());
        assertEquals(0, result.processedCount());
        assertFalse(result.dryRun());
        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void previewCleanSender_dryRunNeverCallsBatchModifyOrDelete() throws IOException, InterruptedException {
        when(gmailClient.listMessages("from:deals@spamco.com", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(
                        new Message().setId("m1"),
                        new Message().setId("m2")
                )));

        SenderCleanResult preview = service.previewCleanSender("deals@spamco.com", "", SenderCleanAction.MARK_READ);
        SenderCleanResult dryFlagResult = service.cleanSender("deals@spamco.com", "", SenderCleanAction.MARK_READ, true);

        assertTrue(preview.dryRun());
        assertEquals(2, preview.matchedCount());
        assertEquals(0, preview.processedCount());
        assertTrue(dryFlagResult.dryRun());
        assertEquals(2, dryFlagResult.matchedCount());
        assertEquals(0, dryFlagResult.processedCount());
        verify(gmailClient, never()).batchModify(any());
        verify(gmailClient, never()).batchDelete(any());
    }

    @Test
    void cleanSender_retriesOnTransient429AndPropagatesListError() throws IOException, InterruptedException {
        when(gmailClient.listMessages("from:deals@spamco.com", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(new Message().setId("m1"))));
        doThrow(new IOException("429 Too Many Requests"))
                .doNothing()
                .when(gmailClient).batchModify(any());

        SenderCleanResult result = service.cleanSender("deals@spamco.com", null, SenderCleanAction.ARCHIVE);

        assertEquals(1, result.processedCount());
        verify(gmailClient, times(2)).batchModify(any());

        ArgumentCaptor<BatchModifyMessagesRequest> captor =
                ArgumentCaptor.forClass(BatchModifyMessagesRequest.class);
        verify(gmailClient, times(2)).batchModify(captor.capture());
        assertNull(captor.getValue().getAddLabelIds());
        assertEquals(List.of("INBOX"), captor.getValue().getRemoveLabelIds());
    }

    @Test
    void cleanSender_propagates429OnListMessagesWithoutMutating() throws IOException {
        when(gmailClient.listMessages("from:deals@spamco.com", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenThrow(new IOException("429 Rate Limit Exceeded"));

        assertThrows(IOException.class,
                () -> service.cleanSender("deals@spamco.com", null, SenderCleanAction.MARK_READ));
        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void validation_rejectsInvalidInputs() {
        assertThrows(NullPointerException.class, () -> new TopSendersService(null, gmailClient));
        assertThrows(NullPointerException.class,
                () -> new TopSendersService(new BatchExecutionService(gmailClient, 0L), null));

        assertThrows(IllegalArgumentException.class, () -> service.analyze(" "));
        assertThrows(IllegalArgumentException.class, () -> service.analyze(null));
        assertThrows(IllegalArgumentException.class, () -> service.analyze("is:unread", 0, 5));
        assertThrows(IllegalArgumentException.class, () -> service.analyze("is:unread", 10, 0));

        assertThrows(NullPointerException.class,
                () -> service.cleanSender(null, "is:unread", SenderCleanAction.MARK_READ));
        assertThrows(NullPointerException.class,
                () -> service.cleanSender("a@b.com", "is:unread", null));
        assertThrows(IllegalArgumentException.class,
                () -> service.cleanSender(" ", "is:unread", SenderCleanAction.MARK_READ));
        assertThrows(IllegalArgumentException.class,
                () -> service.cleanSender(TopSendersService.UNKNOWN_SENDER, "is:unread", SenderCleanAction.MARK_READ));
        assertThrows(IllegalArgumentException.class,
                () -> service.cleanSender("bad sender@b.com", "is:unread", SenderCleanAction.MARK_READ));
    }

    private static Message messageWithFrom(String id, String from) {
        return new Message()
                .setId(id)
                .setPayload(new MessagePart().setHeaders(List.of(
                        new MessagePartHeader().setName("From").setValue(from)
                )));
    }
}
