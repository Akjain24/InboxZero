package com.gmailcleaner;

import com.gmailcleaner.features.markread.MarkReadService;
import com.gmailcleaner.shared.BatchExecutionService;
import com.gmailcleaner.shared.CleanResult;
import com.gmailcleaner.shared.GoogleGmailClient;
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

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.List;

/**
 * InboxZero CLI entry point.
 * Handles OAuth2 authentication and delegates work to isolated feature services.
 */
public class GmailCleaner {

    private static final String APP_NAME = "InboxZero";
    private static final String CREDENTIALS_FILE = "credentials.json";
    private static final String TOKENS_DIR = "tokens";
    private static final List<String> SCOPES = Collections.singletonList(GmailScopes.GMAIL_MODIFY);
    private static final JsonFactory JSON_FACTORY = JacksonFactory.getDefaultInstance();

    public static void main(String[] args) throws Exception {
        printBanner();

        File credFile = new File(CREDENTIALS_FILE);
        if (!credFile.exists()) {
            printCredentialsHelp();
            System.exit(1);
        }

        NetHttpTransport httpTransport = GoogleNetHttpTransport.newTrustedTransport();
        Gmail service = buildGmailService(httpTransport);

        BatchExecutionService batchService = new BatchExecutionService(new GoogleGmailClient(service));
        MarkReadService markReadService = new MarkReadService(batchService);

        CleanResult result = markReadService.markAllUnreadAsRead();
        if (result.matchedCount() == 0) {
            System.out.println("\nNo unread emails found -- inbox is already clean.\n");
            return;
        }

        printSummary(result);
    }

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

        LocalServerReceiver receiver = new LocalServerReceiver.Builder()
                .setPort(8888)
                .build();

        System.out.println("Checking authentication...");
        Credential credential = new AuthorizationCodeInstalledApp(flow, receiver).authorize("user");
        System.out.println("Authenticated successfully.\n");

        return new Gmail.Builder(transport, JSON_FACTORY, credential)
                .setApplicationName(APP_NAME)
                .build();
    }

    private static void printBanner() {
        System.out.println("==================================================");
        System.out.println("              InboxZero  (Java)");
        System.out.println("==================================================");
        System.out.println();
    }

    private static void printSummary(CleanResult result) {
        System.out.println();
        System.out.println("==================================================");
        System.out.printf("Done! Marked %,d emails as read in %.1fs%n",
                result.processedCount(), result.elapsedMs() / 1000.0);
        System.out.println("==================================================");
        System.out.println();
    }

    private static void printCredentialsHelp() {
        System.err.println();
        System.err.println("'credentials.json' not found in the current directory!");
        System.err.println("Place your Google Cloud OAuth Desktop credentials.json in this folder and re-run.");
        System.err.println();
    }
}
