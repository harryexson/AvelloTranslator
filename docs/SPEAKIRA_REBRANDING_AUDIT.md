# Speakira rebranding audit

Status: local implementation complete for customer-facing surfaces; deployment and native store assets remain separate release tasks.

Updated surfaces include the public web pages, billing and business portals, personal pricing, mobile onboarding, Tauri desktop UI, API status messages, setup guides, audit reports, and Vercel build assets. Image asset names and all web allowlists now use `speakira-*` consistently.

Intentional legacy references remain in environment variables (`AVELLO_*`), Neon table and migration names (`avello_*`), cookies, secure-storage keys, event channels, asset compatibility aliases, deployed domains, and provider metadata. These are preserved to avoid breaking existing users and deployments.

Validation: web build, mobile TypeScript check, desktop frontend build, and built-image existence checks pass locally. Native Windows Tauri validation remains blocked until MSVC and Windows SDK installation completes.
