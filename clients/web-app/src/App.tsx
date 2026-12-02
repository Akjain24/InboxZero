import { MotionConfig } from "framer-motion";
import { CleanupWorkbench } from "@/components/CleanupWorkbench";
import { PrivacySection, TermsSection } from "@/components/TrustPortal";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-background text-foreground">
        <header className="border-b border-border bg-card">
          <div className="mx-auto flex max-w-4xl flex-col gap-2 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <div className="flex items-center gap-3">
              <div
                aria-hidden="true"
                className="flex h-8 w-8 items-center justify-center rounded-md bg-primary font-mono text-xs font-semibold text-primary-foreground"
              >
                0
              </div>
              <div>
                <h1 className="text-base font-semibold tracking-tight text-foreground">InboxZero</h1>
                <p className="text-xs text-muted-foreground">
                  Bulk Gmail cleanup in controlled 1,000-message batches
                </p>
              </div>
            </div>

            <span className="w-fit rounded-md border border-border bg-secondary px-2.5 py-1 font-mono text-xs text-muted-foreground">
              v1.0 · gmail.modify
            </span>
          </div>
        </header>

        <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
          <Tabs defaultValue="workbench">
            <TabsList aria-label="InboxZero sections">
              <TabsTrigger value="workbench">Workbench</TabsTrigger>
              <TabsTrigger value="privacy">Privacy & Scopes</TabsTrigger>
              <TabsTrigger value="terms">Terms</TabsTrigger>
            </TabsList>

            <TabsContent value="workbench">
              <CleanupWorkbench />
            </TabsContent>

            <TabsContent value="privacy">
              <PrivacySection />
            </TabsContent>

            <TabsContent value="terms">
              <TermsSection />
            </TabsContent>
          </Tabs>
        </main>
      </div>
    </MotionConfig>
  );
}

export default App;
