# Gmail Unread Cleaner — Java

Marks **all unread Gmail emails as read** in bulk batches.  
Run it manually whenever you want — no schedule needed.

---

## Requirements
- Java 17+ (you have Amazon Corretto 25 ✅)
- Maven 3.6+ (you have 3.9 ✅)
- A `credentials.json` from Google Cloud Console (see Step 1 below)

---

## One-Time Setup

### Step 1 — Get `credentials.json` from Google Cloud (~5 min)

1. Go to https://console.cloud.google.com/
2. Create a project → search **Gmail API** → **Enable** it
3. **APIs & Services → OAuth consent screen**
   - External → fill App name & your Gmail → Save
   - Add scope: `https://www.googleapis.com/auth/gmail.modify`
   - Add your Gmail as a **Test User**
4. **APIs & Services → Credentials**
   - \+ Create Credentials → OAuth client ID → **Desktop app** → Create
   - Download the JSON → rename to **`credentials.json`**
   - Place it in this folder (`cleaner_java/`)

### Step 2 — Build the JAR (once, or after any code change)

```bash
cd cleaner_java
mvn package -q
```

> ✅ The JAR is **already pre-built** at `target/gmail-unread-cleaner-1.0.0.jar`  
> You only need to rebuild if you modify the source code.

---

## Run It (Whenever You Want)

```bash
cd cleaner_java
java -jar target\gmail-unread-cleaner-1.0.0.jar
```

- **First run:** browser opens on port 8888 → log in → Allow → then cleans automatically
- **Every run after:** fully automatic, no browser needed (token stored in `tokens/`)

---

## Re-authenticate (if token expires)

```bash
rmdir /s /q tokens
java -jar target\gmail-unread-cleaner-1.0.0.jar
```

---

## Open in IDE

This is a standard **Maven project** — open the `cleaner_java/` folder directly in:
- **IntelliJ IDEA:** File → Open → select `cleaner_java/`
- **Eclipse:** File → Import → Existing Maven Projects

Main class: `src/main/java/com/gmailcleaner/GmailCleaner.java`
