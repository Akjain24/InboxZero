package com.gmailcleaner.features.dryrun;

import com.gmailcleaner.features.markread.MarkReadService;
import com.gmailcleaner.features.whitelist.WhitelistShieldService;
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
    private WhitelistShieldService whitelistShieldService;

    @BeforeEach
    void setUp() {
        BatchExecutionService batchService = new BatchExecutionService(gmailClient, 0L);
        dryRunService = new DryRunService(batchService, gmailClient);
        markReadService = new MarkReadService(batchService);
        whitelistShieldService = new WhitelistShieldService(batchService);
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
    void run_whitelistShieldConfirmedExecutesWithExclusionQuery() throws IOException, InterruptedException {
        String expectedQuery = "category:promotions -is:starred -from:boss@co.com -from:@bank.com -subject:invoice";
        when(gmailClient.listMessages(expectedQuery, BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(
                        new Message().setId("m1"),
                        new Message().setId("m2")
                )));

        String input = String.join("\n",
                "3",
                "category:promotions",
                "y",
                "n",
                "boss@co.com, @bank.com",
                "invoice",
                "2",
                "y",
                "0"
        ) + "\n";

        ByteArrayOutputStream output = new ByteArrayOutputStream();
        InteractiveMenu menu = menuWithWhitelistForInput(input, output);

        menu.run();

        String printed = output.toString(StandardCharsets.UTF_8);
        assertTrue(printed.contains("Archive (remove from Inbox) applied to 2 non-protected email(s)"));

        ArgumentCaptor<BatchModifyMessagesRequest> captor =
                ArgumentCaptor.forClass(BatchModifyMessagesRequest.class);
        verify(gmailClient).batchModify(captor.capture());
        assertEquals(List.of("m1", "m2"), captor.getValue().getIds());
        assertEquals(List.of("INBOX"), captor.getValue().getRemoveLabelIds());
    }

    @Test
    void run_whitelistShieldDeclinedCancelsWithoutModifying() throws IOException, InterruptedException {
        String expectedQuery = "is:unread -is:starred -category:primary";
        when(gmailClient.listMessages(expectedQuery, BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(new Message().setId("m1"))));

        String input = String.join("\n",
                "3",
                "",
                "y",
                "y",
                "",
                "",
                "1",
                "n",
                "0"
        ) + "\n";

        ByteArrayOutputStream output = new ByteArrayOutputStream();
        InteractiveMenu menu = menuWithWhitelistForInput(input, output);

        menu.run();

        String printed = output.toString(StandardCharsets.UTF_8);
        assertTrue(printed.contains("Cancelled. 0 emails were modified."));
        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void run_whitelistShieldEmptyResultSkipsConfirmation() throws IOException, InterruptedException {
        when(gmailClient.listMessages("is:unread -is:starred", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse());

        String input = String.join("\n",
                "3",
                "",
                "",
                "",
                "",
                "",
                "1",
                "0"
        ) + "\n";

        ByteArrayOutputStream output = new ByteArrayOutputStream();
        InteractiveMenu menu = menuWithWhitelistForInput(input, output);

        menu.run();

        String printed = output.toString(StandardCharsets.UTF_8);
        assertTrue(printed.contains("No non-protected emails matched"));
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

    private InteractiveMenu menuWithWhitelistForInput(String input, ByteArrayOutputStream output) {
        return new InteractiveMenu(
                new ByteArrayInputStream(input.getBytes(StandardCharsets.UTF_8)),
                new PrintStream(output, true, StandardCharsets.UTF_8),
                dryRunService,
                markReadService,
                whitelistShieldService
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
