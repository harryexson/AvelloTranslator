# Speakira technical identifier inventory

| Area | Current identifier | Decision |
|---|---|---|
| Environment | `AVELLO_*` | Preserve; rename only through an approved compatibility migration |
| Database | `avello_users`, `avello_sessions`, `avello_*` policies | Preserve existing schema and data |
| Web | `avello.easytapgo.app` | Preserve until Speakira domain is approved |
| Mobile | Existing application/package identifiers | Preserve installed-app continuity |
| Tauri | Existing `com.avello.desktop` identifier | Preserve until signed migration is planned |
| Billing | Existing Stripe, RevenueCat, Apple, and Google IDs | Preserve; never create duplicate products |
| Storage/events | Existing cookies, secure-storage keys, IPC caption channel | Preserve for session and updater compatibility |

No disruptive identifier migration was executed.
