# Speakira domain migration plan

The existing Avello-hosted domain remains authoritative. When a Speakira domain is approved:

1. Provision DNS and TLS and verify the Vercel custom domain.
2. Add the new origin to CORS, OAuth callbacks, deep links, and CSP.
3. Add webhook endpoints and provider return URLs without removing the old routes.
4. Serve permanent redirects from old public pages after the new deployment is verified.
5. Retain the old domain as an API and authentication compatibility origin during a staged migration.
6. Update mobile and desktop release configuration only in a signed release.

This plan is preparatory; no DNS, domain, callback, or webhook change has been made.
