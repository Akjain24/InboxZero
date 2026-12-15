package com.gmailcleaner.features.dryrun;

import com.gmailcleaner.features.agefilter.AgeCleanAction;
import com.gmailcleaner.features.agefilter.AgeCleanResult;
import com.gmailcleaner.features.agefilter.AgeFilterService;
import com.gmailcleaner.features.attachments.AttachmentCleanAction;
import com.gmailcleaner.features.attachments.AttachmentCleanResult;
import com.gmailcleaner.features.attachments.AttachmentFinderService;
import com.gmailcleaner.features.category.CategoryCleanAction;
import com.gmailcleaner.features.category.CategoryCleanResult;
import com.gmailcleaner.features.category.CategoryCleanerService;
import com.gmailcleaner.features.category.GmailCategory;
import com.gmailcleaner.features.markread.MarkReadService;
import com.gmailcleaner.features.topsenders.SenderCleanAction;
import com.gmailcleaner.features.topsenders.SenderCleanResult;
import com.gmailcleaner.features.topsenders.SenderStat;
import com.gmailcleaner.features.topsenders.TopSendersResult;
import com.gmailcleaner.features.topsenders.TopSendersService;
import com.gmailcleaner.features.trashspam.TrashSpamResult;
import com.gmailcleaner.features.trashspam.TrashSpamScope;
import com.gmailcleaner.features.trashspam.TrashSpamService;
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
    private final TrashSpamService trashSpamService;
    private final CategoryCleanerService categoryCleanerService;
    private final AgeFilterService ageFilterService;
    private final WhitelistShieldService whitelistShieldService;
    private final TopSendersService topSendersService;
    private final AttachmentFinderService attachmentFinderService;

    public InteractiveMenu(
            InputStream in,
            PrintStream out,
            DryRunService dryRunService,
            MarkReadService markReadService) {
        this(in, out, dryRunService, markReadService, null, null, null, null, null, null);
    }

    public InteractiveMenu(
            InputStream in,
            PrintStream out,
            DryRunService dryRunService,
            MarkReadService markReadService,
            TrashSpamService trashSpamService) {
        this(in, out, dryRunService, markReadService, trashSpamService, null, null, null, null, null);
    }

    public InteractiveMenu(
            InputStream in,
            PrintStream out,
            DryRunService dryRunService,
            MarkReadService markReadService,
            TrashSpamService trashSpamService,
            CategoryCleanerService categoryCleanerService) {
        this(in, out, dryRunService, markReadService, trashSpamService, categoryCleanerService, null, null, null, null);
    }

    public InteractiveMenu(
            InputStream in,
            PrintStream out,
            DryRunService dryRunService,
            MarkReadService markReadService,
            TrashSpamService trashSpamService,
            CategoryCleanerService categoryCleanerService,
            AgeFilterService ageFilterService) {
        this(in, out, dryRunService, markReadService, trashSpamService,
                categoryCleanerService, ageFilterService, null, null, null);
    }

    public InteractiveMenu(
            InputStream in,
            PrintStream out,
            DryRunService dryRunService,
            MarkReadService markReadService,
            TrashSpamService trashSpamService,
            CategoryCleanerService categoryCleanerService,
            AgeFilterService ageFilterService,
            WhitelistShieldService whitelistShieldService) {
        this(in, out, dryRunService, markReadService, trashSpamService,
                categoryCleanerService, ageFilterService, whitelistShieldService, null, null);
    }

    public InteractiveMenu(
            InputStream in,
            PrintStream out,
            DryRunService dryRunService,
            MarkReadService markReadService,
            TrashSpamService trashSpamService,
            CategoryCleanerService categoryCleanerService,
            AgeFilterService ageFilterService,
            WhitelistShieldService whitelistShieldService,
            TopSendersService topSendersService) {
        this(in, out, dryRunService, markReadService, trashSpamService,
                categoryCleanerService, ageFilterService, whitelistShieldService, topSendersService, null);
    }

    public InteractiveMenu(
            InputStream in,
            PrintStream out,
            DryRunService dryRunService,
            MarkReadService markReadService,
            TrashSpamService trashSpamService,
            CategoryCleanerService categoryCleanerService,
            AgeFilterService ageFilterService,
            WhitelistShieldService whitelistShieldService,
            TopSendersService topSendersService,
            AttachmentFinderService attachmentFinderService) {
        Objects.requireNonNull(in, "in must not be null");
        this.reader = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8));
        this.out = Objects.requireNonNull(out, "out must not be null");
        this.dryRunService = Objects.requireNonNull(dryRunService, "dryRunService must not be null");
        this.markReadService = Objects.requireNonNull(markReadService, "markReadService must not be null");
        this.trashSpamService = trashSpamService;
        this.categoryCleanerService = categoryCleanerService;
        this.ageFilterService = ageFilterService;
        this.whitelistShieldService = whitelistShieldService;
        this.topSendersService = topSendersService;
        this.attachmentFinderService = attachmentFinderService;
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
                case "4" -> handleCategoryClean();
                case "5" -> handleAgeFilterClean();
                case "6" -> handleWhitelistShieldClean();
                case "7" -> handleTopSendersLeaderboard();
                case "8" -> handleHeavyAttachmentFinder();
                case "0" -> {
                    out.println("Goodbye!");
                    return;
                }
                default -> out.printf("Invalid option. Please choose 1-%d, or 0.%n%n", maxMenuOption());
            }
        }
    }

    private int maxMenuOption() {
        if (attachmentFinderService != null) {
            return 8;
        }
        if (topSendersService != null) {
            return 7;
        }
        if (whitelistShieldService != null) {
            return 6;
        }
        if (ageFilterService != null) {
            return 5;
        }
        if (categoryCleanerService != null) {
            return 4;
        }
        return trashSpamService != null ? 3 : 2;
    }

    private void printMenu() {
        out.println("Choose an action:");
        out.println("  1. Dry-Run Preview (count & sample emails, no changes)");
        out.println("  2. Mark all unread emails as read (preview & confirm)");
        if (trashSpamService != null) {
            out.println("  3. Empty Trash & Clear Spam (preview storage & confirm)");
        }
        if (categoryCleanerService != null) {
            out.println("  4. Category Bulk Cleaner (Promotions / Social / Updates)");
        }
        if (ageFilterService != null) {
            out.println("  5. Age-Based Cleaner (older than X days)");
        }
        if (whitelistShieldService != null) {
            out.println("  6. VIP / Whitelist Shield Cleaner (protect VIPs & starred mail)");
        }
        if (topSendersService != null) {
            out.println("  7. Top Senders Leaderboard (who spams you most)");
        }
        if (attachmentFinderService != null) {
            out.println("  8. Heavy Attachment Finder (larger:5M storage saver)");
        }
        out.println("  0. Exit");
        out.printf("Enter choice [0-%d]: ", maxMenuOption());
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

    private void handleHeavyAttachmentFinder() throws IOException, InterruptedException {
        if (attachmentFinderService == null) {
            out.println("Heavy Attachment Finder is not configured.\n");
            return;
        }

        out.printf("Minimum attachment size in MB [default: %d]: ", AttachmentFinderService.DEFAULT_MIN_SIZE_MB);
        String sizeInput = reader.readLine();
        if (sizeInput == null) {
            return;
        }
        int minSizeMb = AttachmentFinderService.DEFAULT_MIN_SIZE_MB;
        if (!sizeInput.isBlank()) {
            try {
                minSizeMb = Integer.parseInt(sizeInput.trim());
            } catch (NumberFormatException e) {
                out.println("Invalid size. Please enter a positive integer.\n");
                return;
            }
            if (minSizeMb <= 0) {
                out.println("Invalid size. Please enter a positive integer.\n");
                return;
            }
        }

        out.println("Select action:");
        out.println("  1. Archive (remove from Inbox)");
        out.println("  2. Move to Trash");
        out.print("Enter action [1-2]: ");
        String actionChoice = reader.readLine();
        if (actionChoice == null) {
            return;
        }
        AttachmentCleanAction action = switch (actionChoice.trim()) {
            case "1" -> AttachmentCleanAction.ARCHIVE;
            case "2" -> AttachmentCleanAction.TRASH;
            default -> null;
        };
        if (action == null) {
            out.println("Invalid action choice.\n");
            return;
        }

        AttachmentCleanResult preview = attachmentFinderService.preview(minSizeMb, action);
        if (preview.matchedCount() == 0) {
            out.printf("%nNo emails found matching [%s].%n%n", preview.query());
            return;
        }

        String approx = preview.extrapolated() ? "~" : "";
        out.printf("%nQuery [%s] matched %,d email(s) (estimated %s%s).%n",
                preview.query(), preview.matchedCount(), approx, preview.formattedEstimatedStorage());
        out.printf("Proceed with '%s' on %,d email(s)? [y/N]: ",
                action.displayName(), preview.matchedCount());
        String confirm = reader.readLine();
        if (confirm == null || (!confirm.trim().equalsIgnoreCase("y") && !confirm.trim().equalsIgnoreCase("yes"))) {
            out.println("Cancelled. 0 emails were modified.\n");
            return;
        }

        AttachmentCleanResult result = attachmentFinderService.clean(minSizeMb, action);
        out.println();
        out.println("==================================================");
        out.printf("Done! %s applied to %,d heavy email(s) (%s%s) in %.1fs%n",
                action.displayName(), result.processedCount(), approx,
                result.formattedEstimatedStorage(), result.elapsedMs() / 1000.0);
        out.println("==================================================\n");
    }

    private void handleTopSendersLeaderboard() throws IOException, InterruptedException {
        if (topSendersService == null) {
            out.println("Top Senders Leaderboard is not configured.\n");
            return;
        }

        out.printf("Enter Gmail search query [default: %s]: ", DEFAULT_QUERY);
        String rawQuery = reader.readLine();
        if (rawQuery == null) {
            return;
        }
        String query = rawQuery.isBlank() ? DEFAULT_QUERY : rawQuery.trim();

        TopSendersResult leaderboard = topSendersService.analyze(query);
        if (leaderboard.matchedCount() == 0) {
            out.printf("%nNo emails matched [%s].%n%n", leaderboard.query());
            return;
        }

        out.printf("%nScanned %,d of %,d email(s) matching [%s] in %.1fs. Top %d sender(s):%n",
                leaderboard.scannedCount(), leaderboard.matchedCount(),
                leaderboard.query(), leaderboard.elapsedMs() / 1000.0,
                leaderboard.topSenders().size());

        for (int i = 0; i < leaderboard.topSenders().size(); i++) {
            SenderStat stat = leaderboard.topSenders().get(i);
            out.printf("  %d. %s - %,d email(s) (%.1f%%)%n",
                    i + 1, stat.formattedSender(), stat.count(), stat.sharePercent());
        }

        out.printf("%nEnter sender # [1-%d] to clean, or 0 to return: ", leaderboard.topSenders().size());
        String pickInput = reader.readLine();
        if (pickInput == null || pickInput.isBlank() || pickInput.trim().equals("0")) {
            out.println("0 emails were modified.\n");
            return;
        }

        int pick;
        try {
            pick = Integer.parseInt(pickInput.trim());
        } catch (NumberFormatException e) {
            out.println("Invalid sender number.\n");
            return;
        }
        if (pick < 1 || pick > leaderboard.topSenders().size()) {
            out.println("Invalid sender number.\n");
            return;
        }

        SenderStat chosen = leaderboard.topSenders().get(pick - 1);
        out.println("Select action:");
        out.println("  1. Mark as read");
        out.println("  2. Archive (remove from Inbox)");
        out.println("  3. Move to Trash");
        out.print("Enter action [1-3]: ");
        String actionChoice = reader.readLine();
        if (actionChoice == null) {
            return;
        }
        SenderCleanAction action = switch (actionChoice.trim()) {
            case "1" -> SenderCleanAction.MARK_READ;
            case "2" -> SenderCleanAction.ARCHIVE;
            case "3" -> SenderCleanAction.TRASH;
            default -> null;
        };
        if (action == null) {
            out.println("Invalid action choice.\n");
            return;
        }

        SenderCleanResult preview;
        try {
            preview = topSendersService.previewCleanSender(chosen.email(), query, action);
        } catch (IllegalArgumentException e) {
            out.printf("Cannot clean selected sender: %s%n%n", e.getMessage());
            return;
        }

        if (preview.matchedCount() == 0) {
            out.printf("%nNo matching emails for [%s].%n%n", preview.query());
            return;
        }

        out.printf("%nQuery [%s] matched %,d email(s) from %s.%n",
                preview.query(), preview.matchedCount(), chosen.email());
        out.printf("Proceed with '%s' on %,d email(s)? [y/N]: ",
                action.displayName(), preview.matchedCount());
        String confirm = reader.readLine();
        if (confirm == null || (!confirm.trim().equalsIgnoreCase("y") && !confirm.trim().equalsIgnoreCase("yes"))) {
            out.println("Cancelled. 0 emails were modified.\n");
            return;
        }

        SenderCleanResult result = topSendersService.cleanSender(chosen.email(), query, action);
        out.println();
        out.println("==================================================");
        out.printf("Done! %s applied to %,d email(s) from %s in %.1fs%n",
                action.displayName(), result.processedCount(), chosen.email(), result.elapsedMs() / 1000.0);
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

    private void handleCategoryClean() throws IOException, InterruptedException {
        if (categoryCleanerService == null) {
            out.println("Category cleaner is not configured.\n");
            return;
        }

        out.println("Select category:");
        out.println("  1. Promotions");
        out.println("  2. Social");
        out.println("  3. Updates");
        out.print("Enter category [1-3]: ");
        String catChoice = reader.readLine();
        if (catChoice == null) {
            return;
        }
        GmailCategory category = switch (catChoice.trim()) {
            case "1" -> GmailCategory.PROMOTIONS;
            case "2" -> GmailCategory.SOCIAL;
            case "3" -> GmailCategory.UPDATES;
            default -> null;
        };
        if (category == null) {
            out.println("Invalid category choice.\n");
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
        CategoryCleanAction action = switch (actionChoice.trim()) {
            case "1" -> CategoryCleanAction.MARK_READ;
            case "2" -> CategoryCleanAction.ARCHIVE;
            case "3" -> CategoryCleanAction.TRASH;
            default -> null;
        };
        if (action == null) {
            out.println("Invalid action choice.\n");
            return;
        }

        CategoryCleanResult preview = categoryCleanerService.preview(category, action);
        if (preview.matchedCount() == 0) {
            out.printf("%nNo matching emails in %s (%s).%n%n",
                    category.displayName(), action.displayName());
            return;
        }

        out.printf("%nQuery [%s] matched %,d email(s) in %s.%n",
                preview.query(), preview.matchedCount(), category.displayName());
        out.printf("Proceed with '%s' on %,d email(s)? [y/N]: ",
                action.displayName(), preview.matchedCount());
        String confirm = reader.readLine();
        if (confirm == null || (!confirm.trim().equalsIgnoreCase("y") && !confirm.trim().equalsIgnoreCase("yes"))) {
            out.println("Cancelled. 0 emails were modified.\n");
            return;
        }

        CategoryCleanResult result = categoryCleanerService.clean(category, action);
        out.println();
        out.println("==================================================");
        out.printf("Done! %s applied to %,d %s email(s) in %.1fs%n",
                action.displayName(), result.processedCount(), category.displayName(), result.elapsedMs() / 1000.0);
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
