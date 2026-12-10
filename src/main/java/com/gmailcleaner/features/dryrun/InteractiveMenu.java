package com.gmailcleaner.features.dryrun;

import com.gmailcleaner.features.markread.MarkReadService;
import com.gmailcleaner.features.whitelist.WhitelistCleanAction;
import com.gmailcleaner.features.whitelist.WhitelistCleanResult;
import com.gmailcleaner.features.whitelist.WhitelistConfig;
import com.gmailcleaner.features.whitelist.WhitelistShieldService;
import com.gmailcleaner.shared.CleanResult;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.util.Objects;

/**
 * Day 1 Feature: Interactive CLI menu with Dry-Run preview and confirmation before mutations.
 */
public class InteractiveMenu {

    static final String DEFAULT_QUERY = "is:unread";

    private final BufferedReader reader;
    private final PrintStream out;
    private final DryRunService dryRunService;
    private final MarkReadService markReadService;
    private final WhitelistShieldService whitelistShieldService;

    public InteractiveMenu(
            InputStream in,
            PrintStream out,
            DryRunService dryRunService,
            MarkReadService markReadService) {
        this(in, out, dryRunService, markReadService, null);
    }

    public InteractiveMenu(
            InputStream in,
            PrintStream out,
            DryRunService dryRunService,
            MarkReadService markReadService,
            WhitelistShieldService whitelistShieldService) {
        Objects.requireNonNull(in, "in must not be null");
        this.reader = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8));
        this.out = Objects.requireNonNull(out, "out must not be null");
        this.dryRunService = Objects.requireNonNull(dryRunService, "dryRunService must not be null");
        this.markReadService = Objects.requireNonNull(markReadService, "markReadService must not be null");
        this.whitelistShieldService = whitelistShieldService;
    }

    /**
     * Runs the interactive CLI loop until the user chooses Exit (0) or EOF is reached.
     */
    public void run() throws IOException, InterruptedException {
        while (true) {
            printMenu();
            String choice = reader.readLine();
            if (choice == null) {
                return;
            }

            switch (choice.trim()) {
                case "1" -> handleDryRunPreview();
                case "2" -> handleMarkAllUnreadAsRead();
                case "3" -> handleWhitelistShieldClean();
                case "0" -> {
                    out.println("Goodbye!");
                    return;
                }
                default -> out.printf("Invalid option. Please choose 1-%d, or 0.%n%n",
                        whitelistShieldService != null ? 3 : 2);
            }
        }
    }

    private void printMenu() {
        out.println("Choose an action:");
        out.println("  1. Dry-Run Preview (count & sample emails, no changes)");
        out.println("  2. Mark all unread emails as read (preview & confirm)");
        if (whitelistShieldService != null) {
            out.println("  3. VIP / Whitelist Shield Cleaner (protect VIPs & starred mail)");
        }
        out.println("  0. Exit");
        out.printf("Enter choice [0-%d]: ", whitelistShieldService != null ? 3 : 2);
    }

    private void handleDryRunPreview() throws IOException {
        out.printf("Enter Gmail search query [default: %s]: ", DEFAULT_QUERY);
        String rawQuery = reader.readLine();
        if (rawQuery == null) {
            return;
        }

        String query = rawQuery.isBlank() ? DEFAULT_QUERY : rawQuery.trim();
        DryRunResult preview = dryRunService.preview(query);
        printPreview(preview);
        out.println("DRY RUN: 0 emails modified (no changes applied).\n");
    }

    private void handleMarkAllUnreadAsRead() throws IOException, InterruptedException {
        DryRunResult preview = dryRunService.preview(DEFAULT_QUERY);
        if (preview.matchedCount() == 0) {
            out.println("\nNo unread emails found -- inbox is already clean.\n");
            return;
        }

        printPreview(preview);
        out.printf("Proceed with marking %,d unread emails as read? [y/N]: ", preview.matchedCount());
        String confirm = reader.readLine();
        if (confirm == null || (!confirm.trim().equalsIgnoreCase("y") && !confirm.trim().equalsIgnoreCase("yes"))) {
            out.println("Cancelled. 0 emails were modified.\n");
            return;
        }

        CleanResult result = markReadService.markAllUnreadAsRead();
        out.println();
        out.println("==================================================");
        out.printf("Done! Marked %,d emails as read in %.1fs%n",
                result.processedCount(), result.elapsedMs() / 1000.0);
        out.println("==================================================\n");
    }

    private void handleWhitelistShieldClean() throws IOException, InterruptedException {
        if (whitelistShieldService == null) {
            out.println("VIP / Whitelist Shield is not configured.\n");
            return;
        }

        out.printf("Enter base Gmail query [default: %s]: ", DEFAULT_QUERY);
        String rawQuery = reader.readLine();
        if (rawQuery == null) {
            return;
        }
        String baseQuery = rawQuery.isBlank() ? DEFAULT_QUERY : rawQuery.trim();

        out.print("Protect starred emails (-is:starred)? [Y/n]: ");
        String starredChoice = reader.readLine();
        if (starredChoice == null) {
            return;
        }
        boolean protectStarred = !starredChoice.trim().equalsIgnoreCase("n")
                && !starredChoice.trim().equalsIgnoreCase("no");

        out.print("Protect Primary tab (-category:primary)? [y/N]: ");
        String primaryChoice = reader.readLine();
        if (primaryChoice == null) {
            return;
        }
        boolean protectPrimary = primaryChoice.trim().equalsIgnoreCase("y")
                || primaryChoice.trim().equalsIgnoreCase("yes");

        out.print("VIP senders/domains (comma-separated, e.g. boss@co.com, @bank.com, or blank): ");
        String vipInput = reader.readLine();
        if (vipInput == null) {
            return;
        }

        out.print("Protected subject keywords (comma-separated, e.g. invoice, OTP, or blank): ");
        String keywordInput = reader.readLine();
        if (keywordInput == null) {
            return;
        }

        WhitelistConfig config;
        try {
            config = buildWhitelistConfig(protectStarred, protectPrimary, vipInput, keywordInput);
        } catch (IllegalArgumentException e) {
            out.printf("Invalid whitelist rule: %s%n%n", e.getMessage());
            return;
        }

        out.println("Select action:");
        out.println("  1. Mark as read");
        out.println("  2. Archive (remove from Inbox)");
        out.println("  3. Move to Trash");
        out.print("Enter action [1-3]: ");
        String actionChoice = reader.readLine();
        if (actionChoice == null) {
            return;
        }
        WhitelistCleanAction action = switch (actionChoice.trim()) {
            case "1" -> WhitelistCleanAction.MARK_READ;
            case "2" -> WhitelistCleanAction.ARCHIVE;
            case "3" -> WhitelistCleanAction.TRASH;
            default -> null;
        };
        if (action == null) {
            out.println("Invalid action choice.\n");
            return;
        }

        WhitelistCleanResult preview = whitelistShieldService.preview(baseQuery, config, action);
        if (preview.matchedCount() == 0) {
            out.printf("%nNo non-protected emails matched [%s].%n%n", preview.effectiveQuery());
            return;
        }

        out.printf("%nProtected query [%s] matched %,d email(s) (%s).%n",
                preview.effectiveQuery(), preview.matchedCount(), action.displayName());
        out.printf("Proceed with '%s' on %,d non-protected email(s)? [y/N]: ",
                action.displayName(), preview.matchedCount());
        String confirm = reader.readLine();
        if (confirm == null || (!confirm.trim().equalsIgnoreCase("y") && !confirm.trim().equalsIgnoreCase("yes"))) {
            out.println("Cancelled. 0 emails were modified.\n");
            return;
        }

        WhitelistCleanResult result = whitelistShieldService.clean(baseQuery, config, action);
        out.println();
        out.println("==================================================");
        out.printf("Done! %s applied to %,d non-protected email(s) in %.1fs%n",
                action.displayName(), result.processedCount(), result.elapsedMs() / 1000.0);
        out.println("==================================================\n");
    }

    private static WhitelistConfig buildWhitelistConfig(
            boolean protectStarred,
            boolean protectPrimary,
            String vipInput,
            String keywordInput) {
        WhitelistConfig.Builder builder = WhitelistConfig.builder()
                .protectStarred(protectStarred)
                .protectPrimary(protectPrimary);

        if (!vipInput.isBlank()) {
            for (String raw : vipInput.split(",")) {
                String token = raw.trim();
                if (token.isEmpty()) {
                    continue;
                }
                if (token.startsWith("@") || !token.contains("@")) {
                    builder.addDomain(token);
                } else {
                    builder.addSender(token);
                }
            }
        }

        if (!keywordInput.isBlank()) {
            for (String raw : keywordInput.split(",")) {
                String token = raw.trim();
                if (!token.isEmpty()) {
                    builder.addKeyword(token);
                }
            }
        }

        return builder.build();
    }

    private void printPreview(DryRunResult preview) {
        out.println();
        out.printf("Query [%s] matched %,d email(s) in %.1fs.%n",
                preview.query(), preview.matchedCount(), preview.elapsedMs() / 1000.0);

        if (preview.samples().isEmpty()) {
            return;
        }

        out.printf("Showing top %d sample(s):%n", preview.samples().size());
        for (int i = 0; i < preview.samples().size(); i++) {
            EmailPreview sample = preview.samples().get(i);
            out.printf("  %d. %s | From: %s | Date: %s%n",
                    i + 1, sample.subject(), sample.from(), sample.date());
        }
    }
}
