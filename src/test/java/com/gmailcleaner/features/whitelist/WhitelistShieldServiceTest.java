package com.gmailcleaner.features.whitelist;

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
class WhitelistShieldServiceTest {

    @Mock
    private GmailClient gmailClient;

    private WhitelistShieldService service;

    @BeforeEach
    void setUp() {
        service = new WhitelistShieldService(new BatchExecutionService(gmailClient, 0L));
    }

    @Test
    void clean_happyPathPaginatesAndAppliesExclusionQuery() throws IOException, InterruptedException {
        WhitelistConfig config = WhitelistConfig.builder()
                .protectStarred(true)
                .protectPrimary(true)
                .addSender("Boss@Company.com")
                .addDomain("@HDFCBank.net")
                .addKeyword("invoice")
                .addKeyword("tax return")
                .build();

        String expectedExclusion = "-is:starred -category:primary -from:boss@company.com "
                + "-from:@hdfcbank.net -subject:invoice -subject:\"tax return\"";
        String expectedQuery = "category:promotions " + expectedExclusion;

        ListMessagesResponse page1 = new ListMessagesResponse()
                .setMessages(List.of(new Message().setId("m1"), new Message().setId("m2")))
                .setNextPageToken("page-2");
        ListMessagesResponse page2 = new ListMessagesResponse()
                .setMessages(List.of(new Message().setId("m3")));

        when(gmailClient.listMessages(expectedQuery, BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(page1);
        when(gmailClient.listMessages(expectedQuery, BatchExecutionService.MAX_PAGE_SIZE, "page-2"))
                .thenReturn(page2);

        WhitelistCleanResult result = service.clean("category:promotions", config, WhitelistCleanAction.ARCHIVE);

        assertEquals(WhitelistCleanAction.ARCHIVE, result.action());
        assertEquals(expectedExclusion, result.exclusionQuery());
        assertEquals(expectedQuery, result.effectiveQuery());
        assertEquals(3, result.matchedCount());
        assertEquals(3, result.processedCount());
        assertFalse(result.dryRun());

        ArgumentCaptor<BatchModifyMessagesRequest> captor =
                ArgumentCaptor.forClass(BatchModifyMessagesRequest.class);
        verify(gmailClient).batchModify(captor.capture());
        assertEquals(List.of("m1", "m2", "m3"), captor.getValue().getIds());
        assertNull(captor.getValue().getAddLabelIds());
        assertEquals(List.of("INBOX"), captor.getValue().getRemoveLabelIds());
    }

    @Test
    void clean_defaultQueryMarkReadRemovesUnreadLabel() throws IOException, InterruptedException {
        WhitelistConfig config = WhitelistConfig.starredOnly();
        String expectedQuery = "is:unread -is:starred";

        when(gmailClient.listMessages(expectedQuery, BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(new Message().setId("m1"))));

        WhitelistCleanResult result = service.clean(config, WhitelistCleanAction.MARK_READ);

        assertEquals(expectedQuery, result.effectiveQuery());
        assertEquals(1, result.matchedCount());
        assertEquals(1, result.processedCount());

        ArgumentCaptor<BatchModifyMessagesRequest> captor =
                ArgumentCaptor.forClass(BatchModifyMessagesRequest.class);
        verify(gmailClient).batchModify(captor.capture());
        assertNull(captor.getValue().getAddLabelIds());
        assertEquals(List.of("UNREAD"), captor.getValue().getRemoveLabelIds());
    }

    @Test
    void clean_trashAddsTrashAndRemovesInboxLabel() throws IOException, InterruptedException {
        WhitelistConfig config = new WhitelistConfig(false, false, List.of(), List.of(), List.of());
        String expectedQuery = "older_than:90d";

        when(gmailClient.listMessages(expectedQuery, BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(new Message().setId("m1"))));

        WhitelistCleanResult result = service.clean("older_than:90d", config, WhitelistCleanAction.TRASH);

        assertEquals("", result.exclusionQuery());
        assertEquals(expectedQuery, result.effectiveQuery());
        assertEquals(1, result.processedCount());

        ArgumentCaptor<BatchModifyMessagesRequest> captor =
                ArgumentCaptor.forClass(BatchModifyMessagesRequest.class);
        verify(gmailClient).batchModify(captor.capture());
        assertEquals(List.of("TRASH"), captor.getValue().getAddLabelIds());
        assertEquals(List.of("INBOX"), captor.getValue().getRemoveLabelIds());
    }

    @Test
    void clean_emptyResultReturnsZeroAndSkipsBatchModify() throws IOException, InterruptedException {
        WhitelistConfig config = WhitelistConfig.starredOnly();
        when(gmailClient.listMessages("is:unread -is:starred", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse());

        WhitelistCleanResult result = service.clean(config, WhitelistCleanAction.MARK_READ);

        assertEquals(0, result.matchedCount());
        assertEquals(0, result.processedCount());
        assertFalse(result.dryRun());
        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void preview_dryRunCountsMatchesWithoutCallingBatchModify() throws IOException, InterruptedException {
        WhitelistConfig config = WhitelistConfig.builder()
                .protectStarred(true)
                .addDomain("stripe.com")
                .build();
        String expectedQuery = "in:inbox -is:starred -from:@stripe.com";

        when(gmailClient.listMessages(expectedQuery, BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(
                        new Message().setId("m1"),
                        new Message().setId("m2")
                )));

        WhitelistCleanResult result = service.preview(config, WhitelistCleanAction.TRASH);

        assertEquals(expectedQuery, result.effectiveQuery());
        assertEquals(2, result.matchedCount());
        assertEquals(0, result.processedCount());
        assertTrue(result.dryRun());
        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void clean_withDryRunFlagTrueNeverMutates() throws IOException, InterruptedException {
        WhitelistConfig config = WhitelistConfig.starredOnly();
        when(gmailClient.listMessages("category:social -is:starred", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(new Message().setId("m1"))));

        WhitelistCleanResult result = service.clean("category:social", config, WhitelistCleanAction.ARCHIVE, true);

        assertEquals(1, result.matchedCount());
        assertEquals(0, result.processedCount());
        assertTrue(result.dryRun());
        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void clean_propagates429OnListMessagesWithoutMutating() throws IOException {
        WhitelistConfig config = WhitelistConfig.starredOnly();
        when(gmailClient.listMessages("is:unread -is:starred", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenThrow(new IOException("429 Too Many Requests"));

        assertThrows(IOException.class, () -> service.clean(config, WhitelistCleanAction.MARK_READ));
        verify(gmailClient, never()).batchModify(any());
    }

    @Test
    void clean_propagates429OnBatchModify() throws IOException {
        WhitelistConfig config = WhitelistConfig.starredOnly();
        when(gmailClient.listMessages("in:inbox -is:starred", BatchExecutionService.MAX_PAGE_SIZE, null))
                .thenReturn(new ListMessagesResponse().setMessages(List.of(new Message().setId("m1"))));
        doThrow(new IOException("429 Rate Limit Exceeded"))
                .when(gmailClient).batchModify(any());

        assertThrows(IOException.class, () -> service.clean(config, WhitelistCleanAction.TRASH));
    }

    @Test
    void config_normalizesDeduplicatesAndValidatesInputs() {
        WhitelistConfig config = WhitelistConfig.builder()
                .addSenders(List.of(" Alice@Example.com ", "alice@example.com"))
                .addDomains(List.of("@@Bank.COM", "bank.com"))
                .addKeywords(List.of(" \"OTP\" ", "OTP"))
                .build();

        assertEquals(List.of("alice@example.com"), config.vipSenders());
        assertEquals(List.of("bank.com"), config.vipDomains());
        assertEquals(List.of("OTP"), config.protectedKeywords());

        assertThrows(IllegalArgumentException.class, () -> WhitelistConfig.builder().addSender("not-an-email").build());
        assertThrows(IllegalArgumentException.class, () -> WhitelistConfig.builder().addSender("@domain.com").build());
        assertThrows(IllegalArgumentException.class, () -> WhitelistConfig.builder().addDomain("localhost").build());
        assertThrows(IllegalArgumentException.class, () -> WhitelistConfig.builder().addDomain(".bad.com").build());
        assertThrows(IllegalArgumentException.class, () -> WhitelistConfig.builder().addKeyword("  ").build());
        assertThrows(IllegalArgumentException.class, () -> config.applyTo("   "));
        assertThrows(IllegalArgumentException.class, () -> service.clean(" ", config, WhitelistCleanAction.ARCHIVE));
        assertThrows(NullPointerException.class, () -> service.clean(null, WhitelistCleanAction.ARCHIVE));
        assertThrows(NullPointerException.class, () -> service.clean(config, null));
        assertThrows(NullPointerException.class, () -> new WhitelistShieldService(null));
    }
}
