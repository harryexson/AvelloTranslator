# Persistent audit handoff

Phase: baseline and critical remediation. Branch: `audit/speakira-production-remediation`. Last committed baseline: `4620726`; audit changes remain uncommitted.

Read MASTER_AUDIT.md and REMEDIATION_TRACKER.md first. Preserve pending billing UI and streaming changes plus unrelated untracked `.agents`, attachments, root app.json and skills-lock.json. Do not add secrets or attachments to Git.

Completed: Stripe credential-mode guard, subscription-specific refund hold and regressions; 40 billing tests passed. Full discovered suite previously passed 80/80. Mobile typecheck, desktop frontend build, 4 desktop unit tests and 3 module tests passed. Added public dependency copy, audit runner/CI and persistent records. Mobile history now workspace-scoped; desktop account changes clear transcript and floating captions. Interactive privacy tests remain pending. No deployment.

Next commands:

```powershell
node scripts/run-audit-tests.mjs
npm.cmd run typecheck
npm.cmd run desktop:check
npm.cmd run test:desktop
git diff --check
```

Loopback tests may require permission outside sandbox networking. Do not skip failures silently. Update test evidence after results.

Next highest-priority work: exercise workspace history switching on actual clients, including delayed reads/writes and sign-out; complete refund-to-invoice resolution for modern Stripe charge events without invoice (currently returns 503 without mutating subscriptions), durable review and refund ordering; inspect recurring price/quantity and trial eligibility; connect persistent streaming reservations before exposing client sessions. Review current stream-safety.mjs and tests rather than overwriting existing adapter hardening. Workers from the previous attempt failed with usage limits; do not assume their assigned tasks completed.

External blockers: actual test Price IDs and verified Stripe test configuration; store sandbox accounts; paid provider testing budget and fixtures/bilingual review; native C++ workload and real target devices; signing credentials. Production changes still require approval.
