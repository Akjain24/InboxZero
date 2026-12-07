import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { GMAIL_MODIFY_SCOPE } from "@/lib/batchPlan";

export function PrivacySection() {
  return (
    <Card>
      <CardHeader className="border-b border-border pb-4">
        <CardTitle>Privacy Policy & Google OAuth Disclosure</CardTitle>
        <CardDescription>
          Written for Google API Services User Data Policy compliance and Chrome Web Store review.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6 pt-6 text-sm leading-relaxed text-foreground">
        <section className="space-y-2">
          <h3 className="font-semibold">1. Data InboxZero accesses</h3>
          <p className="text-muted-foreground">
            When you connect your Google account, InboxZero requests the{" "}
            <code className="font-mono text-xs text-foreground">{GMAIL_MODIFY_SCOPE}</code> scope.
            It uses this scope to list message IDs matching your chosen cleanup query (such as{" "}
            <code className="font-mono text-xs text-foreground">is:unread</code>) and to update
            Gmail labels in batches.
          </p>
        </section>

        <section className="space-y-2">
          <h3 className="font-semibold">2. What InboxZero never collects</h3>
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
            <li>Message bodies, attachment files, and full email threads are never downloaded or stored.</li>
            <li>No Gmail data is sent to third-party analytics, ad networks, or AI training pipelines.</li>
            <li>OAuth tokens remain on your local machine or browser profile storage and are never sold or shared.</li>
          </ul>
        </section>

        <section className="space-y-2">
          <h3 className="font-semibold">3. Google Limited Use compliance</h3>
          <p className="text-muted-foreground">
            InboxZero&apos;s use of information received from Google APIs adheres to the Google API
            Services User Data Policy, including the Limited Use requirements.
          </p>
        </section>

        <section className="space-y-2">
          <h3 className="font-semibold">4. Revoking access</h3>
          <p className="text-muted-foreground">
            You can revoke InboxZero&apos;s access at any time from your Google Account Third-party
            connections page or by deleting your local <code className="font-mono text-xs text-foreground">tokens/</code>{" "}
            directory.
          </p>
        </section>
      </CardContent>
    </Card>
  );
}

export function TermsSection() {
  return (
    <Card>
      <CardHeader className="border-b border-border pb-4">
        <CardTitle>Terms of Use</CardTitle>
        <CardDescription>
          Plain terms governing bulk Gmail label actions and local client execution.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6 pt-6 text-sm leading-relaxed text-foreground">
        <section className="space-y-2">
          <h3 className="font-semibold">1. User-initiated actions</h3>
          <p className="text-muted-foreground">
            InboxZero only runs cleanup queries and label modifications when you explicitly confirm
            an action. Always review the dry-run count before confirming a bulk operation.
          </p>
        </section>

        <section className="space-y-2">
          <h3 className="font-semibold">2. Gmail API quotas and availability</h3>
          <p className="text-muted-foreground">
            Batch operations depend on Google Gmail API availability and per-user rate limits. If
            Google returns a rate-limit error, InboxZero stops the run rather than retrying
            indefinitely.
          </p>
        </section>

        <section className="space-y-2">
          <h3 className="font-semibold">3. Software warranty</h3>
          <p className="text-muted-foreground">
            InboxZero is provided as open-source software without warranty. Verify backups or dry-run
            counts before running destructive cleanup tools once enabled.
          </p>
        </section>
      </CardContent>
    </Card>
  );
}
