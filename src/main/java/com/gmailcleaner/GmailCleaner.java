package com.gmailcleaner;

import com.google.api.client.auth.oauth2.Credential;
import com.google.api.client.extensions.java6.auth.oauth2.AuthorizationCodeInstalledApp;
import com.google.api.client.extensions.jetty.auth.oauth2.LocalServerReceiver;
import com.google.api.client.googleapis.auth.oauth2.GoogleAuthorizationCodeFlow;
import com.google.api.client.googleapis.auth.oauth2.GoogleClientSecrets;
import com.google.api.client.googleapis.javanet.GoogleNetHttpTransport;
import com.google.api.client.http.javanet.NetHttpTransport;
import com.google.api.client.json.JsonFactory;
import com.google.api.client.json.jackson2.JacksonFactory;
import com.google.api.client.util.store.FileDataStoreFactory;
import com.google.api.services.gmail.Gmail;
import com.google.api.services.gmail.GmailScopes;
import com.google.api.services.gmail.model.BatchModifyMessagesRequest;
import com.google.api.services.gmail.model.ListMessagesResponse;
import com.google.api.services.gmail.model.Message;

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Gmail Unread Cleaner
 * --------------------
 * Fetches every unread email in your Gmail account and marks them all as read
 * using the Gmail API batchModify endpoint.
 *
 * Build :  mvn package
 * Run   :  java -jar target/gmail-unread-cleaner-1.0.0.jar
 *
 * On the first run a browser window opens so you can log in and authorise.
 * The OAuth token is then stored in  tokens/  so future runs need no browser.
 */
public class GmailCleaner {

    // ── Constants ──────────────────────────────────────────────────────────────

    private static final String APP_NAME        = "Gmail Unread Cleaner";
    private static final String CREDENTIALS_FILE = "credentials.json";
    private static final String TOKENS_DIR       = "tokens";

    /** Gmail modify scope — allows reading AND modifying (labels) messages. */
    private static final List<String> SCOPES =
            Collections.singletonList(GmailScopes.GMAIL_MODIFY);

    private static final JsonFactory JSON_FACTORY = JacksonFactory.getDefaultInstance();

    /** Gmail batchModify accepts at most 1000 message IDs per call. */
    private static final int BATCH_SIZE      = 1000;

    /** Messages per page when listing unread mail (500 is the API max). */
    private static final int PAGE_SIZE       = 500;

    /** Small pause between batch calls to stay within Gmail rate limits (ms). */
    private static final int PAUSE_BETWEEN_BATCHES_MS = 300;

    // ── Entry point ────────────────────────────────────────────────────────────

    public static void main(String[] args) throws Exception {

        printBanner();

        // 1. Check credentials file
        File credFile = new File(CREDENTIALS_FILE);
        if (!credFile.exists()) {
            printCredentialsHelp();
            System.exit(1);
        }

        // 2. Build the Gmail service (opens browser on first run for OAuth)
        NetHttpTransport httpTransport = GoogleNetHttpTransport.newTrustedTransport();
        Gmail service = buildGmailService(httpTransport);

        long startTime = System.currentTimeMillis();

        // 3. Fetch all unread message IDs
        List<String> unreadIds = fetchAllUnreadIds(service);

        if (unreadIds.isEmpty()) {
            System.out.println("\n🎉  No unread emails found — inbox is already clean!\n");
            return;
        }

        System.out.printf("%n📊  Total unread emails : %,d%n", unreadIds.size());

        // 4. Mark them all as read
        markAllAsRead(service, unreadIds);

        long elapsed = System.currentTimeMillis() - startTime;
        printSummary(unreadIds.size(), elapsed);
    }

    // ── Build Gmail service ────────────────────────────────────────────────────

    private static Gmail buildGmailService(NetHttpTransport transport) throws Exception {

        GoogleClientSecrets clientSecrets;
        try (InputStreamReader reader = new InputStreamReader(
                new FileInputStream(CREDENTIALS_FILE), StandardCharsets.UTF_8)) {
            clientSecrets = GoogleClientSecrets.load(JSON_FACTORY, reader);
        }

        GoogleAuthorizationCodeFlow flow = new GoogleAuthorizationCodeFlow.Builder(
                transport, JSON_FACTORY, clientSecrets, SCOPES)
                .setDataStoreFactory(new FileDataStoreFactory(new File(TOKENS_DIR)))
                .setAccessType("offline")
                .build();

        // LocalServerReceiver spins up a tiny local HTTP server to receive the
        // OAuth redirect, then opens your default browser automatically.
        LocalServerReceiver receiver = new LocalServerReceiver.Builder()
                .setPort(8888)
                .build();

        System.out.println("🔐  Checking authentication...");
        Credential credential = new AuthorizationCodeInstalledApp(flow, receiver).authorize("user");
        System.out.println("✅  Authenticated successfully.\n");

        return new Gmail.Builder(transport, JSON_FACTORY, credential)
                .setApplicationName(APP_NAME)
                .build();
    }

    // ── Fetch all unread IDs ───────────────────────────────────────────────────

    private static List<String> fetchAllUnreadIds(Gmail service) throws Exception {

        List<String> ids = new ArrayList<>();
        String pageToken = null;
        int page = 0;

        System.out.println("📬  Fetching unread email IDs...");

        do {
            page++;
            Gmail.Users.Messages.List request = service.users().messages()
                    .list("me")
                    .setQ("is:unread")
                    .setMaxResults((long) PAGE_SIZE);

            if (pageToken != null) {
                request.setPageToken(pageToken);
            }

            ListMessagesResponse response = request.execute();
            List<Message> messages = response.getMessages();

            if (messages != null) {
                for (Message m : messages) {
                    ids.add(m.getId());
                }
            }

            System.out.printf("  Page %d → %,d unread emails found so far...%n", page, ids.size());
            pageToken = response.getNextPageToken();

        } while (pageToken != null);

        return ids;
    }

    // ── Mark all as read ───────────────────────────────────────────────────────

    private static void markAllAsRead(Gmail service, List<String> allIds) throws Exception {

        int total        = allIds.size();
        int totalBatches = (int) Math.ceil((double) total / BATCH_SIZE);

        System.out.printf("%n📦  Processing %,d emails in %d batch(es) of up to %d...%n%n",
                total, totalBatches, BATCH_SIZE);

        for (int i = 0; i < total; i += BATCH_SIZE) {

            int batchNum = (i / BATCH_SIZE) + 1;
            List<String> chunk = allIds.subList(i, Math.min(i + BATCH_SIZE, total));

            System.out.printf("  ⚙️   Batch %d/%d : marking %,d emails as read... ",
                    batchNum, totalBatches, chunk.size());

            BatchModifyMessagesRequest body = new BatchModifyMessagesRequest()
                    .setIds(chunk)
                    .setRemoveLabelIds(Collections.singletonList("UNREAD"));

            service.users().messages().batchModify("me", body).execute();

            System.out.println("✅");

            // Brief pause to respect Gmail API rate limits
            if (i + BATCH_SIZE < total) {
                Thread.sleep(PAUSE_BETWEEN_BATCHES_MS);
            }
        }
    }

    // ── Helpers ────────────────────────────────────────────────────────────────

    private static void printBanner() {
        System.out.println("==================================================");
        System.out.println("         Gmail Unread Cleaner  🧹  (Java)");
        System.out.println("==================================================");
        System.out.println();
    }

    private static void printSummary(int count, long elapsedMs) {
        System.out.println();
        System.out.println("==================================================");
        System.out.printf("✅  Done!  Marked %,d emails as read in %.1fs%n",
                count, elapsedMs / 1000.0);
        System.out.println("==================================================");
        System.out.println();
    }

    private static void printCredentialsHelp() {
        System.err.println();
        System.err.println("❌  'credentials.json' not found in the current directory!");
        System.err.println();
        System.err.println("Please follow these steps:");
        System.err.println("  1. Go to  https://console.cloud.google.com/");
        System.err.println("  2. Create a project → search 'Gmail API' → Enable it");
        System.err.println("  3. APIs & Services → OAuth consent screen");
        System.err.println("     • External → fill App name & email → Save");
        System.err.println("     • Add scope: https://www.googleapis.com/auth/gmail.modify");
        System.err.println("     • Add your Gmail as a Test User");
        System.err.println("  4. APIs & Services → Credentials");
        System.err.println("     • + Create Credentials → OAuth client ID");
        System.err.println("     • Application type: Desktop app → Create");
        System.err.println("     • Download JSON → rename to credentials.json");
        System.err.println("     • Place it next to the JAR file");
        System.err.println("  5. Run:  java -jar target/gmail-unread-cleaner-1.0.0.jar");
        System.err.println();
    }
}
