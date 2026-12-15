package com.gmailcleaner.features.dryrun;

import com.gmailcleaner.features.agefilter.AgeFilterService;
import com.gmailcleaner.features.attachments.AttachmentFinderService;
import com.gmailcleaner.features.category.CategoryCleanerService;
import com.gmailcleaner.features.markread.MarkReadService;
import com.gmailcleaner.features.topsenders.TopSendersService;
import com.gmailcleaner.features.trashspam.TrashSpamScope;
import com.gmailcleaner.features.trashspam.TrashSpamService;
import com.gmailcleaner.features.whitelist.WhitelistShieldService;
import com.gmailcleaner.shared.BatchExecutionService;
import com.gmailcleaner.shared.GmailClient;
import com.google.api.services.gmail.model.BatchDeleteMessagesRequest;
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
    private TrashSpamService trashSpamService;
    private CategoryCleanerService categoryCleanerService;
    private AgeFilterService ageFilterService;
    private WhitelistShieldService whitelistShieldService;
    private TopSendersService topSendersService;
    private AttachmentFinderService attachmentFinderService;

    @BeforeEach
    void setUp() {
        BatchExecutionService batchService = new BatchExecutionService(gmailClient, 0L);
        dryRunService = new DryRunService(batchService, gmailClient);
        markReadService = new MarkReadService(batchService);
        trashSpamService = new TrashSpamService(batchService, gmailClient);
        categoryCleanerService = new CategoryCleanerService(batchService);
        ageFilterService = new AgeFilterService(batchService);
        whitelistShieldService = new WhitelistShieldService(batchService);
        topSendersService = new TopSendersService(batchService, gmailClient);
        attachmentFinderService = new AttachmentFinderService(batchService, gmailClient);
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
                "6",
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
                "6",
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
                "6",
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

    @Test
    void run_ageFilterConfirmedExecutesAfterPreview() throws IOException, InterruptedException {
        when(gmailClient.listMessages("older_than:90d in:inbox", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(
                        new Message().setId("m1"),
                        new Message().setId("m2")
                )));

        ByteArrayOutputStream output = new ByteArrayOutputStream();
        InteractiveMenu menu = menuWithAgeFilterInput("5\n90\n2\ny\n0\n", output);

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
        InteractiveMenu menu = menuWithAgeFilterInput("5\n30\n3\nn\n0\n", output);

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
        InteractiveMenu menu = menuWithAgeFilterInput("5\n0\n5\n365\n1\n0\n", output);

        menu.run();

        String printed = output.toString(StandardCharsets.UTF_8);
        assertTrue(printed.contains("Invalid number of days"));
        assertTrue(printed.contains("No matching emails older than 365 day(s)"));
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
        InteractiveMenu menu = menuWithCategory("4\n1\n1\ny\n0\n", output);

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
        InteractiveMenu menu = menuWithCategory("4\n2\n2\nn\n0\n", output);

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
                trashSpamService,
                categoryCleanerService
        );
    }

    private InteractiveMenu menuForInput(String input, ByteArrayOutputStream output) {
        return new InteractiveMenu(
                new ByteArrayInputStream(input.getBytes(StandardCharsets.UTF_8)),
                new PrintStream(output, true, StandardCharsets.UTF_8),
                dryRunService,
                markReadService,
                trashSpamService
        );
    }

    private InteractiveMenu menuWithAgeFilterInput(String input, ByteArrayOutputStream output) {
        return new InteractiveMenu(
                new ByteArrayInputStream(input.getBytes(StandardCharsets.UTF_8)),
                new PrintStream(output, true, StandardCharsets.UTF_8),
                dryRunService,
                markReadService,
                trashSpamService,
                categoryCleanerService,
                ageFilterService
        );
    }

    @Test
    void run_topSendersLeaderboardViewOnlyNeverMutates() throws IOException, InterruptedException {
        when(gmailClient.listMessages("is:unread", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(
                        new Message().setId("m1"),
                        new Message().setId("m2")
                )));
        when(gmailClient.getMessageMetadata("m1", List.of("From")))
                .thenReturn(sampleMessage("m1", "SpamCo <deals@spamco.com>", "Sale"));
        when(gmailClient.getMessageMetadata("m2", List.of("From")))
                .thenReturn(sampleMessage("m2", "deals@spamco.com", "Sale 2"));

        ByteArrayOutputStream output = new ByteArrayOutputStream();
        InteractiveMenu menu = menuWithTopSendersForInput("7\n\n0\n0\n", output);

        menu.run();

        String printed = output.toString(StandardCharsets.UTF_8);
        assertTrue(printed.contains("SpamCo <deals@spamco.com> - 2 email(s) (100.0%)"));
        assertTrue(printed.contains("0 emails were modified."));
        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void run_topSendersCleanSelectedSenderConfirmedExecutesBatchModify() throws IOException, InterruptedException {
        when(gmailClient.listMessages("category:promotions", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(
                        new Message().setId("m1"),
                        new Message().setId("m2")
                )));
        when(gmailClient.getMessageMetadata("m1", List.of("From")))
                .thenReturn(sampleMessage("m1", "deals@spamco.com", "Sale"));
        when(gmailClient.getMessageMetadata("m2", List.of("From")))
                .thenReturn(sampleMessage("m2", "news@other.com", "News"));
        when(gmailClient.listMessages("category:promotions from:deals@spamco.com",
                BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(new Message().setId("m1"))));

        String input = String.join("\n",
                "7",
                "category:promotions",
                "1",
                "1",
                "y",
                "0"
        ) + "\n";

        ByteArrayOutputStream output = new ByteArrayOutputStream();
        InteractiveMenu menu = menuWithTopSendersForInput(input, output);

        menu.run();

        String printed = output.toString(StandardCharsets.UTF_8);
        assertTrue(printed.contains("Mark as read applied to 1 email(s) from deals@spamco.com"));
        ArgumentCaptor<BatchModifyMessagesRequest> captor =
                ArgumentCaptor.forClass(BatchModifyMessagesRequest.class);
        verify(gmailClient).batchModify(captor.capture());
        assertEquals(List.of("m1"), captor.getValue().getIds());
        assertEquals(List.of("UNREAD"), captor.getValue().getRemoveLabelIds());
    }

    @Test
    void run_topSendersEmptyResultSkipsCleanPrompt() throws IOException, InterruptedException {
        when(gmailClient.listMessages("is:unread", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse());

        ByteArrayOutputStream output = new ByteArrayOutputStream();
        InteractiveMenu menu = menuWithTopSendersForInput("7\n\n0\n", output);

        menu.run();

        String printed = output.toString(StandardCharsets.UTF_8);
        assertTrue(printed.contains("No emails matched [is:unread]."));
        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void run_heavyAttachmentFinderConfirmedExecutesAfterPreview() throws IOException, InterruptedException {
        when(gmailClient.listMessages("larger:5M", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(
                        new Message().setId("a1"),
                        new Message().setId("a2")
                )));
        when(gmailClient.getMessageMinimal("a1")).thenReturn(new Message().setId("a1").setSizeEstimate(5_242_880));
        when(gmailClient.getMessageMinimal("a2")).thenReturn(new Message().setId("a2").setSizeEstimate(5_242_880));

        ByteArrayOutputStream output = new ByteArrayOutputStream();
        InteractiveMenu menu = menuWithAttachmentsForInput("8\n\n2\ny\n0\n", output);

        menu.run();

        String printed = output.toString(StandardCharsets.UTF_8);
        assertTrue(printed.contains("matched 2 email(s) (estimated 10.0 MB)"));
        assertTrue(printed.contains("Move to Trash applied to 2 heavy email(s) (10.0 MB)"));
        ArgumentCaptor<BatchModifyMessagesRequest> captor =
                ArgumentCaptor.forClass(BatchModifyMessagesRequest.class);
        verify(gmailClient).batchModify(captor.capture());
        assertEquals(List.of("a1", "a2"), captor.getValue().getIds());
        assertEquals(List.of("TRASH"), captor.getValue().getAddLabelIds());
    }

    @Test
    void run_heavyAttachmentFinderDeclinedCancelsWithoutMutating() throws IOException, InterruptedException {
        when(gmailClient.listMessages("larger:10M", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(new Message().setId("a1"))));
        when(gmailClient.getMessageMinimal("a1")).thenReturn(new Message().setId("a1").setSizeEstimate(10_485_760));

        ByteArrayOutputStream output = new ByteArrayOutputStream();
        InteractiveMenu menu = menuWithAttachmentsForInput("8\n10\n1\nn\n0\n", output);

        menu.run();

        String printed = output.toString(StandardCharsets.UTF_8);
        assertTrue(printed.contains("Cancelled. 0 emails were modified."));
        verify(gmailClient, never()).batchModify(any());
    }

    private InteractiveMenu menuWithAttachmentsForInput(String input, ByteArrayOutputStream output) {
        return new InteractiveMenu(
                new ByteArrayInputStream(input.getBytes(StandardCharsets.UTF_8)),
                new PrintStream(output, true, StandardCharsets.UTF_8),
                dryRunService,
                markReadService,
                trashSpamService,
                categoryCleanerService,
                ageFilterService,
                whitelistShieldService,
                topSendersService,
                attachmentFinderService
        );
    }

    private InteractiveMenu menuWithTopSendersForInput(String input, ByteArrayOutputStream output) {
        return new InteractiveMenu(
                new ByteArrayInputStream(input.getBytes(StandardCharsets.UTF_8)),
                new PrintStream(output, true, StandardCharsets.UTF_8),
                dryRunService,
                markReadService,
                trashSpamService,
                categoryCleanerService,
                ageFilterService,
                whitelistShieldService,
                topSendersService
        );
    }

    private InteractiveMenu menuWithWhitelistForInput(String input, ByteArrayOutputStream output) {
        return new InteractiveMenu(
                new ByteArrayInputStream(input.getBytes(StandardCharsets.UTF_8)),
                new PrintStream(output, true, StandardCharsets.UTF_8),
                dryRunService,
                markReadService,
                trashSpamService,
                categoryCleanerService,
                ageFilterService,
                whitelistShieldService
        );
    }

    @Test
    void run_trashSpamConfirmedDeletesAfterPreview() throws IOException, InterruptedException {
        when(gmailClient.listMessages(TrashSpamScope.BOTH.query(), BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(
                        new Message().setId("t1"),
                        new Message().setId("s1")
                )));
        when(gmailClient.getMessageMinimal("t1")).thenReturn(new Message().setId("t1").setSizeEstimate(1024));
        when(gmailClient.getMessageMinimal("s1")).thenReturn(new Message().setId("s1").setSizeEstimate(1024));

        ByteArrayOutputStream output = new ByteArrayOutputStream();
        InteractiveMenu menu = menuForInput("3\ny\n0\n", output);

        menu.run();

        String printed = output.toString(StandardCharsets.UTF_8);
        assertTrue(printed.contains("Permanently deleted 2 emails (2.0 KB freed)"));
        ArgumentCaptor<BatchDeleteMessagesRequest> captor =
                ArgumentCaptor.forClass(BatchDeleteMessagesRequest.class);
        verify(gmailClient).batchDelete(captor.capture());
        assertEquals(List.of("t1", "s1"), captor.getValue().getIds());
    }

    @Test
    void run_trashSpamDeclinedCancelsWithoutDeleting() throws IOException, InterruptedException {
        when(gmailClient.listMessages(TrashSpamScope.BOTH.query(), BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(new Message().setId("t1"))));
        when(gmailClient.getMessageMinimal("t1")).thenReturn(new Message().setId("t1").setSizeEstimate(2048));

        ByteArrayOutputStream output = new ByteArrayOutputStream();
        InteractiveMenu menu = menuForInput("3\nn\n0\n", output);

        menu.run();

        String printed = output.toString(StandardCharsets.UTF_8);
        assertTrue(printed.contains("Cancelled. 0 emails were deleted."));
        verify(gmailClient, never()).batchDelete(any());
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
