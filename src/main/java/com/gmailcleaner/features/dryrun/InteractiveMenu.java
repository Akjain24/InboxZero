package com.gmailcleaner.features.dryrun;

import com.gmailcleaner.features.agefilter.AgeCleanAction;
import com.gmailcleaner.features.agefilter.AgeCleanResult;
import com.gmailcleaner.features.agefilter.AgeFilterService;
import com.gmailcleaner.features.markread.MarkReadService;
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
    private final AgeFilterService ageFilterService;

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
            AgeFilterService ageFilterService) {
        Objects.requireNonNull(in, "in must not be null");
        this.reader = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8));
        this.out = Objects.requireNonNull(out, "out must not be null");
        this.dryRunService = Objects.requireNonNull(dryRunService, "dryRunService must not be null");
        this.markReadService = Objects.requireNonNull(markReadService, "markReadService must not be null");
        this.ageFilterService = ageFilterService;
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
                case "3" -> handleAgeFilterClean();
                case "0" -> {
                    out.println("Goodbye!");
                    return;
                }
                default -> out.printf("Invalid option. Please choose 1-%d, or 0.%n%n",
                        ageFilterService != null ? 3 : 2);
            }
        }
    }

    private void printMenu() {
        out.println("Choose an action:");
        out.println("  1. Dry-Run Preview (count & sample emails, no changes)");
        out.println("  2. Mark all unread emails as read (preview & confirm)");
        if (ageFilterService != null) {
            out.println("  3. Age-Based Cleaner (older than X days)");
        }
        out.println("  0. Exit");
        out.printf("Enter choice [0-%d]: ", ageFilterService != null ? 3 : 2);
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

    private void handleAgeFilterClean() throws IOException, InterruptedException {
        if (ageFilterService == null) {
            out.println("Age-based cleaner is not configured.\n");
            return;
        }

        out.print("Enter age threshold in days (e.g., 30, 90, 365): ");
        String daysInput = reader.readLine();
        if (daysInput == null) {
            return;
        }
        int days;
        try {
            days = Integer.parseInt(daysInput.trim());
        } catch (NumberFormatException e) {
            out.println("Invalid number of days. Please enter a positive integer.\n");
            return;
        }
        if (days <= 0) {
            out.println("Invalid number of days. Please enter a positive integer.\n");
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
        AgeCleanAction action = switch (actionChoice.trim()) {
            case "1" -> AgeCleanAction.MARK_READ;
            case "2" -> AgeCleanAction.ARCHIVE;
            case "3" -> AgeCleanAction.TRASH;
            default -> null;
        };
        if (action == null) {
            out.println("Invalid action choice.\n");
            return;
        }

        AgeCleanResult preview = ageFilterService.preview(days, action);
        if (preview.matchedCount() == 0) {
            out.printf("%nNo matching emails older than %,d day(s) (%s).%n%n",
                    days, action.displayName());
            return;
        }

        out.printf("%nQuery [%s] matched %,d email(s) older than %,d day(s).%n",
                preview.query(), preview.matchedCount(), days);
        out.printf("Proceed with '%s' on %,d email(s)? [y/N]: ",
                action.displayName(), preview.matchedCount());
        String confirm = reader.readLine();
        if (confirm == null || (!confirm.trim().equalsIgnoreCase("y") && !confirm.trim().equalsIgnoreCase("yes"))) {
            out.println("Cancelled. 0 emails were modified.\n");
            return;
        }

        AgeCleanResult result = ageFilterService.clean(days, action);
        out.println();
        out.println("==================================================");
        out.printf("Done! %s applied to %,d email(s) older than %,d day(s) in %.1fs%n",
                action.displayName(), result.processedCount(), days, result.elapsedMs() / 1000.0);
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
