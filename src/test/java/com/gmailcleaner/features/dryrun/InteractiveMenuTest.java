package com.gmailcleaner.features.dryrun;

import com.gmailcleaner.features.category.CategoryCleanerService;
import com.gmailcleaner.features.markread.MarkReadService;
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

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class InteractiveMenuTest {

    @Mock
    private GmailClient gmailClient;

    private DryRunService dryRunService;
    private MarkReadService markReadService;
    private CategoryCleanerService categoryCleanerService;

    @BeforeEach
    void setUp() {
        BatchExecutionService batchService = new BatchExecutionService(gmailClient, 0L);
        dryRunService = new DryRunService(batchService, gmailClient);
        markReadService = new MarkReadService(batchService);
        categoryCleanerService = new CategoryCleanerService(batchService);
    }

    @Test
    void run_dryRunOptionUsesDefaultQueryAndNeverMutates() throws IOException, InterruptedException {
        when(gmailClient.listMessages("is:unread", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(
                        new Message().setId("m1"),
                        new Message().setId("m2")
                )));
        when(gmailClient.getMessageMetadata("m1", DryRunService.PREVIEW_HEADERS))
                .thenReturn(sampleMessage("m1", "a@b.com", "Test 1"));
        when(gmailClient.getMessageMetadata("m2", DryRunService.PREVIEW_HEADERS))
                .thenReturn(sampleMessage("m2", "c@d.com", "Test 2"));

        ByteArrayOutputStream output = new ByteArrayOutputStream();
        InteractiveMenu menu = menuForInput("1\n\n0\n", output);

        menu.run();

        String printed = output.toString(StandardCharsets.UTF_8);
        assertTrue(printed.contains("matched 2 email(s)"));
        assertTrue(printed.contains("DRY RUN: 0 emails modified"));
        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void run_markReadConfirmedExecutesAfterPreview() throws IOException, InterruptedException {
        when(gmailClient.listMessages("is:unread", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(
                        new Message().setId("m1"),
                        new Message().setId("m2"),
                        new Message().setId("m3")
                )));
        when(gmailClient.getMessageMetadata("m1", DryRunService.PREVIEW_HEADERS))
                .thenReturn(sampleMessage("m1", "a@b.com", "Promo"));
        when(gmailClient.getMessageMetadata("m2", DryRunService.PREVIEW_HEADERS))
                .thenReturn(sampleMessage("m2", "b@b.com", "News"));
        when(gmailClient.getMessageMetadata("m3", DryRunService.PREVIEW_HEADERS))
                .thenReturn(sampleMessage("m3", "c@b.com", "Update"));

        ByteArrayOutputStream output = new ByteArrayOutputStream();
        InteractiveMenu menu = menuForInput("2\ny\n0\n", output);

        menu.run();

        String printed = output.toString(StandardCharsets.UTF_8);
        assertTrue(printed.contains("Marked 3 emails as read"));

        ArgumentCaptor<BatchModifyMessagesRequest> captor =
                ArgumentCaptor.forClass(BatchModifyMessagesRequest.class);
        verify(gmailClient).batchModify(captor.capture());
        assertEquals(List.of("m1", "m2", "m3"), captor.getValue().getIds());
    }

    @Test
    void run_markReadDeclinedCancelsWithoutModifying() throws IOException, InterruptedException {
        when(gmailClient.listMessages("is:unread", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(new Message().setId("m1"))));
        when(gmailClient.getMessageMetadata("m1", DryRunService.PREVIEW_HEADERS))
                .thenReturn(sampleMessage("m1", "a@b.com", "Alert"));

        ByteArrayOutputStream output = new ByteArrayOutputStream();
        InteractiveMenu menu = menuForInput("2\nn\n0\n", output);

        menu.run();

        String printed = output.toString(StandardCharsets.UTF_8);
        assertTrue(printed.contains("Cancelled. 0 emails were modified."));
        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void run_markReadWithEmptyInboxSkipsConfirmationAndMutation() throws IOException, InterruptedException {
        when(gmailClient.listMessages("is:unread", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse());

        ByteArrayOutputStream output = new ByteArrayOutputStream();
        InteractiveMenu menu = menuForInput("2\n0\n", output);

        menu.run();

        String printed = output.toString(StandardCharsets.UTF_8);
        assertTrue(printed.contains("inbox is already clean"));
        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void run_propagates429ErrorFromDryRunService() throws IOException {
        when(gmailClient.listMessages("category:promotions", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenThrow(new IOException("429 Too Many Requests"));

        ByteArrayOutputStream output = new ByteArrayOutputStream();
        InteractiveMenu menu = menuForInput("1\ncategory:promotions\n", output);

        assertThrows(IOException.class, menu::run);
        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void run_categoryCleanConfirmedExecutesAfterPreview() throws IOException, InterruptedException {
        when(gmailClient.listMessages("category:promotions is:unread", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(
                        new Message().setId("p1"),
                        new Message().setId("p2")
                )));

        ByteArrayOutputStream output = new ByteArrayOutputStream();
        InteractiveMenu menu = menuWithCategory("3\n1\n1\ny\n0\n", output);

        menu.run();

        String printed = output.toString(StandardCharsets.UTF_8);
        assertTrue(printed.contains("Mark as read applied to 2 Promotions email(s)"));

        ArgumentCaptor<BatchModifyMessagesRequest> captor =
                ArgumentCaptor.forClass(BatchModifyMessagesRequest.class);
        verify(gmailClient).batchModify(captor.capture());
        assertEquals(List.of("p1", "p2"), captor.getValue().getIds());
        assertEquals(List.of("UNREAD"), captor.getValue().getRemoveLabelIds());
    }

    @Test
    void run_categoryCleanDeclinedCancelsWithoutModifying() throws IOException, InterruptedException {
        when(gmailClient.listMessages("category:social in:inbox", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(new Message().setId("s1"))));

        ByteArrayOutputStream output = new ByteArrayOutputStream();
        InteractiveMenu menu = menuWithCategory("3\n2\n2\nn\n0\n", output);

        menu.run();

        String printed = output.toString(StandardCharsets.UTF_8);
        assertTrue(printed.contains("Cancelled. 0 emails were modified."));
        verify(gmailClient, never()).batchModify(any());
    }

    private InteractiveMenu menuWithCategory(String input, ByteArrayOutputStream output) {
        return new InteractiveMenu(
                new ByteArrayInputStream(input.getBytes(StandardCharsets.UTF_8)),
                new PrintStream(output, true, StandardCharsets.UTF_8),
                dryRunService,
                markReadService,
                categoryCleanerService
        );
    }

    private InteractiveMenu menuForInput(String input, ByteArrayOutputStream output) {
        return new InteractiveMenu(
                new ByteArrayInputStream(input.getBytes(StandardCharsets.UTF_8)),
                new PrintStream(output, true, StandardCharsets.UTF_8),
                dryRunService,
                markReadService
        );
    }

    private static Message sampleMessage(String id, String from, String subject) {
        return new Message()
                .setId(id)
                .setPayload(new MessagePart().setHeaders(List.of(
                        new MessagePartHeader().setName("From").setValue(from),
                        new MessagePartHeader().setName("Subject").setValue(subject),
                        new MessagePartHeader().setName("Date").setValue("Mon, 1 Dec 2026")
                )));
    }
}
