# InboxZero V2 — Daily Build Roadmap

Every feature is built in isolation under `src/main/java/com/gmailcleaner/features/`, backed by JUnit 5 + Mockito unit tests, verified with `mvn test`, and pushed on a feature branch (`feat/day-X-*`).

| Day | Feature | Package | Status |
|---|---|---|---|
| **Day 0** | Modularize codebase + JUnit 5 unit tests + monorepo client folders | `shared/`, `features/markread/` | ✅ Done |
| **Day 1** | Interactive CLI Menu + Dry-Run Preview Mode | `features/dryrun/` | ⏳ Pending |
| **Day 2** | Empty Trash & Clear Spam (+ storage freed estimate) | `features/trashspam/` | ⏳ Pending |
| **Day 3** | Category Bulk Cleaner (Promotions / Social / Updates) | `features/category/` | ⏳ Pending |
| **Day 4** | Age-Based Cleaner (Older than X days) | `features/agefilter/` | ⏳ Pending |
| **Day 5** | VIP / Whitelist Shield (protect important senders & starred mail) | `features/whitelist/` | ⏳ Pending |
| **Day 6** | Top Senders Leaderboard ("Who Spams You Most") | `features/topsenders/` | ⏳ Pending |
| **Day 7** | Heavy Attachment Finder (`larger:5M` storage saver) | `features/attachments/` | ⏳ Pending |
