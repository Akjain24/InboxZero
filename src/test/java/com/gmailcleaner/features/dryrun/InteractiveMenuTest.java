package com.gmailcleaner.features.dryrun;

import com.gmailcleaner.features.agefilter.AgeFilterService;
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
    private AgeFilterService ageFilterService;

    @BeforeEach
    void setUp() {
        BatchExecutionService batchService = new BatchExecutionService(gmailClient, 0L);
        dryRunService = new DryRunService(batchService, gmailClient);
        markReadService = new MarkReadService(batchService);
        ageFilterService = new AgeFilterService(batchService);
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
    void run_ageFilterConfirmedExecutesAfterPreview() throws IOException, InterruptedException {
        when(gmailClient.listMessages("older_than:90d in:inbox", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(
                        new Message().setId("m1"),
                        new Message().setId("m2")
                )));

        ByteArrayOutputStream output = new ByteArrayOutputStream();
        InteractiveMenu menu = menuWithAgeFilterInput("3\n90\n2\ny\n0\n", output);

        menu.run();

        String printed = output.toString(StandardCharsets.UTF_8);
        assertTrue(printed.contains("matched 2 email(s) older than 90 day(s)"));
        assertTrue(printed.contains("Archive (remove from Inbox) applied to 2 email(s) older than 90 day(s)"));

        ArgumentCaptor<BatchModifyMessagesRequest> captor =
                ArgumentCaptor.forClass(BatchModifyMessagesRequest.class);
        verify(gmailClient).batchModify(captor.capture());
        assertEquals(List.of("m1", "m2"), captor.getValue().getIds());
        assertEquals(List.of("INBOX"), captor.getValue().getRemoveLabelIds());
    }

    @Test
    void run_ageFilterDeclinedCancelsWithoutMutating() throws IOException, InterruptedException {
        when(gmailClient.listMessages("older_than:30d", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(new Message().setId("m1"))));

        ByteArrayOutputStream output = new ByteArrayOutputStream();
        InteractiveMenu menu = menuWithAgeFilterInput("3\n30\n3\nn\n0\n", output);

        menu.run();

        String printed = output.toString(StandardCharsets.UTF_8);
        assertTrue(printed.contains("Cancelled. 0 emails were modified."));
        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void run_ageFilterEmptyResultAndInvalidDaysDoNotMutate() throws IOException, InterruptedException {
        when(gmailClient.listMessages("older_than:365d is:unread", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse());

        ByteArrayOutputStream output = new ByteArrayOutputStream();
        InteractiveMenu menu = menuWithAgeFilterInput("3\n0\n3\n365\n1\n0\n", output);

        menu.run();

        String printed = output.toString(StandardCharsets.UTF_8);
        assertTrue(printed.contains("Invalid number of days"));
        assertTrue(printed.contains("No matching emails older than 365 day(s)"));
        verify(gmailClient, never()).batchModify(any());
    }

    private InteractiveMenu menuForInput(String input, ByteArrayOutputStream output) {
        return new InteractiveMenu(
                new ByteArrayInputStream(input.getBytes(StandardCharsets.UTF_8)),
                new PrintStream(output, true, StandardCharsets.UTF_8),
                dryRunService,
                markReadService
        );
    }

    private InteractiveMenu menuWithAgeFilterInput(String input, ByteArrayOutputStream output) {
        return new InteractiveMenu(
                new ByteArrayInputStream(input.getBytes(StandardCharsets.UTF_8)),
                new PrintStream(output, true, StandardCharsets.UTF_8),
                dryRunService,
                markReadService,
                ageFilterService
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
