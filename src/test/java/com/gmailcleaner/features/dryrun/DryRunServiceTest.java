package com.gmailcleaner.features.dryrun;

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
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class DryRunServiceTest {

    @Mock
    private GmailClient gmailClient;

    private DryRunService service;

    @BeforeEach
    void setUp() {
        service = new DryRunService(new BatchExecutionService(gmailClient, 0L), gmailClient);
    }

    @Test
    void preview_happyPathPaginatesCountsAllAndFetchesSamplesWithoutMutating() throws IOException {
        ListMessagesResponse page1 = new ListMessagesResponse()
                .setMessages(List.of(new Message().setId("m1"), new Message().setId("m2")))
                .setNextPageToken("page-2");
        ListMessagesResponse page2 = new ListMessagesResponse()
                .setMessages(List.of(new Message().setId("m3")));

        when(gmailClient.listMessages("is:unread", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(page1);
        when(gmailClient.listMessages("is:unread", BatchExecutionService.MAX_PAGE_SIZE, "page-2"))
                .thenReturn(page2);

        when(gmailClient.getMessageMetadata("m1", DryRunService.PREVIEW_HEADERS))
                .thenReturn(messageWithHeaders("m1", "alice@example.com", "Hello 1", "Mon, 1 Dec 2026", "Snippet 1"));
        when(gmailClient.getMessageMetadata("m2", DryRunService.PREVIEW_HEADERS))
                .thenReturn(messageWithHeaders("m2", "bob@example.com", "Hello 2", "Tue, 2 Dec 2026", "Snippet 2"));

        DryRunResult result = service.preview("is:unread", 2);

        assertEquals("is:unread", result.query());
        assertEquals(3, result.matchedCount());
        assertEquals(2, result.samples().size());
        assertEquals("alice@example.com", result.samples().get(0).from());
        assertEquals("Hello 1", result.samples().get(0).subject());
        assertEquals("bob@example.com", result.samples().get(1).from());

        verify(gmailClient, times(2)).getMessageMetadata(anyString(), anyList());
        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void preview_usesFallbacksWhenMetadataHeadersAreMissing() throws IOException {
        when(gmailClient.listMessages("is:unread", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(new Message().setId("m1"))));
        when(gmailClient.getMessageMetadata("m1", DryRunService.PREVIEW_HEADERS))
                .thenReturn(new Message().setId("m1"));

        DryRunResult result = service.preview("is:unread");

        assertEquals(1, result.matchedCount());
        EmailPreview sample = result.samples().get(0);
        assertEquals("m1", sample.id());
        assertEquals("(unknown)", sample.from());
        assertEquals("(no subject)", sample.subject());
        assertEquals("", sample.date());
        assertEquals("", sample.snippet());
        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void preview_emptyResultReturnsZeroAndSkipsMetadataAndMutations() throws IOException {
        when(gmailClient.listMessages("is:unread", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse());

        DryRunResult result = service.preview("is:unread");

        assertEquals(0, result.matchedCount());
        assertTrue(result.samples().isEmpty());
        verify(gmailClient, never()).getMessageMetadata(anyString(), anyList());
        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void preview_zeroSampleLimitCountsAllWithoutFetchingMetadata() throws IOException {
        when(gmailClient.listMessages("is:unread", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(new Message().setId("m1"))));

        DryRunResult result = service.preview("is:unread", 0);

        assertEquals(1, result.matchedCount());
        assertTrue(result.samples().isEmpty());
        verify(gmailClient, never()).getMessageMetadata(anyString(), anyList());
        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void preview_propagates429OnListMessagesWithoutMutating() throws IOException {
        when(gmailClient.listMessages("is:unread", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenThrow(new IOException("429 Too Many Requests"));

        assertThrows(IOException.class, () -> service.preview("is:unread"));
        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void preview_propagates429OnMetadataFetchWithoutMutating() throws IOException {
        when(gmailClient.listMessages("is:unread", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(new Message().setId("m1"))));
        when(gmailClient.getMessageMetadata("m1", DryRunService.PREVIEW_HEADERS))
                .thenThrow(new IOException("429 Rate Limit Exceeded"));

        assertThrows(IOException.class, () -> service.preview("is:unread"));
        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void preview_rejectsBlankQueryAndNegativeLimit() {
        assertThrows(IllegalArgumentException.class, () -> service.preview("   "));
        assertThrows(IllegalArgumentException.class, () -> service.preview(null));
        assertThrows(IllegalArgumentException.class, () -> service.preview("is:unread", -1));
    }

    private static Message messageWithHeaders(
            String id,
            String from,
            String subject,
            String date,
            String snippet) {
        return new Message()
                .setId(id)
                .setSnippet(snippet)
                .setPayload(new MessagePart().setHeaders(List.of(
                        new MessagePartHeader().setName("From").setValue(from),
                        new MessagePartHeader().setName("Subject").setValue(subject),
                        new MessagePartHeader().setName("Date").setValue(date)
                )));
    }
}
