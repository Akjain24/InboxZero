import { MotionConfig } from "framer-motion";
import { TrashSpamCleaner } from "@/components/TrashSpamCleaner";

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-background text-foreground">
        <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur-sm">
          <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <div className="flex items-center gap-3">
              <div
                aria-hidden="true"
                className="flex h-8 w-8 items-center justify-center rounded-md bg-primary font-mono text-xs font-semibold text-primary-foreground"
              >
                0
              </div>
              <div>
                <h1 className="text-sm font-semibold tracking-tight text-foreground sm:text-base">
                  InboxZero
                </h1>
                <p className="text-xs text-muted-foreground">
                  Trash &amp; Spam storage cleaner
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className="rounded-md border border-[#0F766E]/30 bg-[#0F766E]/10 px-2.5 py-1 font-mono text-xs font-medium text-[#0F766E]">
                Interactive Preview
              </span>
              <span className="rounded-md border border-border bg-secondary px-2.5 py-1 font-mono text-xs text-muted-foreground">
                Day 2 · Trash &amp; Spam
              </span>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
          <TrashSpamCleaner />
        </main>
      </div>
    </MotionConfig>
  );
}

export default App;
