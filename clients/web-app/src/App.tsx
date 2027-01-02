import { useState } from "react";
import { MotionConfig } from "framer-motion";
import { AgeFilterCleaner } from "@/components/AgeFilterCleaner";
import { AttachmentFinder } from "@/components/AttachmentFinder";
import { CategoryCleaner } from "@/components/CategoryCleaner";
import { InboxOverview } from "@/components/InboxOverview";
import { TopSendersLeaderboard } from "@/components/TopSendersLeaderboard";
import { TrashSpamCleaner } from "@/components/TrashSpamCleaner";
import { CleanupWorkbench } from "@/components/CleanupWorkbench";
import { PrivacySection, TermsSection } from "@/components/TrustPortal";
import { VipShield } from "@/components/VipShield";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export function App() {
  const [activeTab, setActiveTab] = useState<string>("overview");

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
                  Header-only bulk Gmail cleanup workbench
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className="rounded-md border border-[#0F766E]/30 bg-[#0F766E]/10 px-2.5 py-1 font-mono text-xs font-medium text-[#0F766E]">
                Interactive Preview
              </span>
              <span className="rounded-md border border-border bg-secondary px-2.5 py-1 font-mono text-xs text-muted-foreground">
                v1.0
              </span>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList aria-label="InboxZero sections" className="h-auto flex-wrap">
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="workbench">Cleanup Workbench</TabsTrigger>
              <TabsTrigger value="top-senders">Top Senders</TabsTrigger>
              <TabsTrigger value="categories">Categories</TabsTrigger>
              <TabsTrigger value="age-filter">Age Filter</TabsTrigger>
              <TabsTrigger value="trash-spam">Trash &amp; Spam</TabsTrigger>
              <TabsTrigger value="attachments">Heavy Attachments</TabsTrigger>
              <TabsTrigger value="vip-shield">VIP Shield</TabsTrigger>
              <TabsTrigger value="privacy">Privacy & Scopes</TabsTrigger>
              <TabsTrigger value="terms">Terms</TabsTrigger>
            </TabsList>

            <TabsContent value="overview">
              <InboxOverview onOpenTab={setActiveTab} />
            </TabsContent>

            <TabsContent value="workbench">
              <CleanupWorkbench />
            </TabsContent>

            <TabsContent value="top-senders">
              <TopSendersLeaderboard />
            </TabsContent>

            <TabsContent value="categories">
              <CategoryCleaner />
            </TabsContent>

            <TabsContent value="age-filter">
              <AgeFilterCleaner />
            </TabsContent>
            
            <TabsContent value="trash-spam">
              <TrashSpamCleaner />
            </TabsContent>

            <TabsContent value="attachments">
              <AttachmentFinder />
            </TabsContent>

            <TabsContent value="vip-shield">
              <VipShield />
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
