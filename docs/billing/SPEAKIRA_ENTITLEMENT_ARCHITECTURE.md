# Entitlement architecture

```mermaid
flowchart TD
 Identity[Neon identity] --> Membership[Selected workspace membership]
 Membership --> Billing[Verified Stripe or RevenueCat state / eligible Free]
 Billing --> Policy[Module, country, tester and directional language policy]
 Policy --> Quota[Atomic workspace quota reservation]
 Quota --> Gateway[Translation gateway]
 Gateway --> Settlement[Usage settlement]
```

The protected interpret operation evaluates policy before provider calls. GET `/api/billing?action=entitlements&account=UUID` returns effective workspace permissions. All inputs to entitlement resolution are server records. Paid access does not override disabled modules. Modules 2–4 remain denied, with no invented commercial allocations. Client-side integration of the read endpoint is incomplete; the server operation remains authoritative.
