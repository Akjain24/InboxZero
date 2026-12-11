package com.gmailcleaner.features.topsenders;

import com.gmailcleaner.shared.BatchExecutionService;
import com.gmailcleaner.shared.GmailClient;
import com.google.api.services.gmail.model.ListMessagesResponse;
import com.google.api.services.gmail.model.Message;
import com.google.api.services.gmail.model.MessagePart;
import com.google.api.services.gmail.model.MessagePartHeader;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.io.IOException;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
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
    void analyze_happyPathPaginatesAggregatesAndRanksWithoutMutating() throws IOException {
        ListMessagesResponse page1 = new ListMessagesResponse()
                .setMessages(List.of(
                        new Message().setId("m1"),
                        new Message().setId("m2"),
                        new Message().setId("m3")))
                .setNextPageToken("page-2");
        ListMessagesResponse page2 = new ListMessagesResponse()
                .setMessages(List.of(new Message().setId("m4")));

        when(gmailClient.listMessages("is:unread", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(page1);
        when(gmailClient.listMessages("is:unread", BatchExecutionService.MAX_PAGE_SIZE, "page-2"))
                .thenReturn(page2);

        when(gmailClient.getMessageMetadata("m1", TopSendersService.FROM_HEADER))
                .thenReturn(messageFrom("\"Daily Deals\" <deals@shop.com>"));
        when(gmailClient.getMessageMetadata("m2", TopSendersService.FROM_HEADER))
                .thenReturn(messageFrom("DEALS@SHOP.COM"));
        when(gmailClient.getMessageMetadata("m3", TopSendersService.FROM_HEADER))
                .thenReturn(messageFrom("Alerts <alerts@bank.com>"));
        when(gmailClient.getMessageMetadata("m4", TopSendersService.FROM_HEADER))
                .thenReturn(messageFrom("deals@shop.com"));

        TopSendersResult result = service.analyze();

        assertEquals("is:unread", result.query());
        assertEquals(4, result.totalMatched());
        assertEquals(4, result.scannedCount());
        assertEquals(2, result.leaderboard().size());

        SenderStat top = result.leaderboard().get(0);
        assertEquals("deals@shop.com", top.senderEmail());
        assertEquals("Daily Deals", top.displayName());
        assertEquals(3, top.messageCount());

        SenderStat second = result.leaderboard().get(1);
        assertEquals("alerts@bank.com", second.senderEmail());
        assertEquals(1, second.messageCount());

        verify(gmailClient, never()).batchModify(any());
        verify(gmailClient, never()).batchDelete(any());
    }

    @Test
    void analyze_respectsScanLimitAndTopN() throws IOException {
        when(gmailClient.listMessages("category:promotions", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(
                        new Message().setId("m1"),
                        new Message().setId("m2"),
                        new Message().setId("m3"))));
        when(gmailClient.getMessageMetadata("m1", TopSendersService.FROM_HEADER))
                .thenReturn(messageFrom("a@x.com"));
        when(gmailClient.getMessageMetadata("m2", TopSendersService.FROM_HEADER))
                .thenReturn(messageFrom("b@x.com"));

        TopSendersResult result = service.analyze("category:promotions", 2, 1);

        assertEquals(3, result.totalMatched());
        assertEquals(2, result.scannedCount());
        assertEquals(1, result.leaderboard().size());
        assertEquals("a@x.com", result.leaderboard().get(0).senderEmail());
        verify(gmailClient, never()).getMessageMetadata("m3", TopSendersService.FROM_HEADER);
    }

    @Test
    void analyze_emptyResultReturnsEmptyLeaderboard() throws IOException {
        when(gmailClient.listMessages("is:unread", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse());

        TopSendersResult result = service.analyze();

        assertEquals(0, result.totalMatched());
        assertEquals(0, result.scannedCount());
        assertTrue(result.leaderboard().isEmpty());
        verify(gmailClient, never()).getMessageMetadata(any(), any());
    }

    @Test
    void analyze_handlesMissingFromHeaderGracefully() throws IOException {
        when(gmailClient.listMessages("is:unread", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(new Message().setId("m1"))));
        when(gmailClient.getMessageMetadata("m1", TopSendersService.FROM_HEADER))
                .thenReturn(new Message().setId("m1"));

        TopSendersResult result = service.analyze();

        assertEquals(1, result.leaderboard().size());
        assertEquals("(unknown)", result.leaderboard().get(0).senderEmail());
    }

    @Test
    void analyze_propagates429OnListMessagesAndMetadata() throws IOException {
        when(gmailClient.listMessages("is:unread", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenThrow(new IOException("429 Too Many Requests"));

        assertThrows(IOException.class, () -> service.analyze());
        verify(gmailClient, never()).batchModify(any());

        when(gmailClient.listMessages("in:inbox", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(new Message().setId("m1"))));
        when(gmailClient.getMessageMetadata("m1", TopSendersService.FROM_HEADER))
                .thenThrow(new IOException("429 Rate Limit Exceeded"));

        assertThrows(IOException.class, () -> service.analyze("in:inbox"));
    }

    @Test
    void analyze_rejectsInvalidArguments() {
        assertThrows(IllegalArgumentException.class, () -> service.analyze("   "));
        assertThrows(IllegalArgumentException.class, () -> service.analyze("is:unread", 0, 5));
        assertThrows(IllegalArgumentException.class, () -> service.analyze("is:unread", 10, 0));
        assertThrows(NullPointerException.class, () -> new TopSendersService(null, gmailClient));
        assertThrows(NullPointerException.class, () -> new TopSendersService(new BatchExecutionService(gmailClient, 0L), null));
    }

    private static Message messageFrom(String from) {
        return new Message().setPayload(new MessagePart().setHeaders(List.of(
                new MessagePartHeader().setName("From").setValue(from)
        )));
    }
}
