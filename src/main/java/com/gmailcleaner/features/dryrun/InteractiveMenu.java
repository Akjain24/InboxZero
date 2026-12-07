package com.gmailcleaner.features.dryrun;

import com.gmailcleaner.features.markread.MarkReadService;
import com.gmailcleaner.features.trashspam.TrashSpamResult;
import com.gmailcleaner.features.trashspam.TrashSpamScope;
import com.gmailcleaner.features.trashspam.TrashSpamService;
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
    private final TrashSpamService trashSpamService;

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
            TrashSpamService trashSpamService) {
        Objects.requireNonNull(in, "in must not be null");
        this.reader = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8));
        this.out = Objects.requireNonNull(out, "out must not be null");
        this.dryRunService = Objects.requireNonNull(dryRunService, "dryRunService must not be null");
        this.markReadService = Objects.requireNonNull(markReadService, "markReadService must not be null");
        this.trashSpamService = trashSpamService;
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
                case "3" -> handleTrashSpamCleanup();
                case "0" -> {
                    out.println("Goodbye!");
                    return;
                }
                default -> out.println("Invalid option. Please choose 1, 2, 3, or 0.\n");
            }
        }
    }

    private void printMenu() {
        out.println("Choose an action:");
        out.println("  1. Dry-Run Preview (count & sample emails, no changes)");
        out.println("  2. Mark all unread emails as read (preview & confirm)");
        if (trashSpamService != null) {
            out.println("  3. Empty Trash & Clear Spam (preview storage & confirm)");
        }
        out.println("  0. Exit");
        out.printf("Enter choice [0-%d]: ", trashSpamService != null ? 3 : 2);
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

    private void handleTrashSpamCleanup() throws IOException, InterruptedException {
        if (trashSpamService == null) {
            out.println("Trash & Spam cleaner is not configured.\n");
            return;
        }

        TrashSpamResult preview = trashSpamService.preview(TrashSpamScope.BOTH);
        if (preview.matchedCount() == 0) {
            out.println("\nTrash and Spam are already empty.\n");
            return;
        }

        String approx = preview.extrapolated() ? "~" : "";
        out.printf("%nFound %,d message(s) in %s (estimated %s%s to free).%n",
                preview.matchedCount(), preview.scope().displayName(), approx, preview.formattedStorageFreed());
        out.printf("Permanently delete %,d message(s)? This cannot be undone! [y/N]: ", preview.matchedCount());

        String confirm = reader.readLine();
        if (confirm == null || (!confirm.trim().equalsIgnoreCase("y") && !confirm.trim().equalsIgnoreCase("yes"))) {
            out.println("Cancelled. 0 emails were deleted.\n");
            return;
        }

        TrashSpamResult result = trashSpamService.clean(TrashSpamScope.BOTH);
        out.println();
        out.println("==================================================");
        out.printf("Done! Permanently deleted %,d emails (%s%s freed) in %.1fs%n",
                result.deletedCount(), approx, result.formattedStorageFreed(), result.elapsedMs() / 1000.0);
        out.println("==================================================\n");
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
