# Speakira subscription testing setup

Speakira uses Stripe Checkout in test mode for business subscriptions purchased on the website. Personal subscriptions use Apple and Google in-app purchases, with RevenueCat verifying store receipts. This guide configures sandbox purchases only. Keep `AVELLO_BILLING_ENABLED=0` until the provider credentials and approved bindings for the purchase path you are testing are in place.

## Business subscriptions with Stripe test mode

1. In the Stripe Dashboard, switch to a **sandbox/test environment**. Create three recurring monthly prices in USD. Create these monthly prices exactly: Business Starter `$49/month` (500 minutes, 3 named staff, 1 location), Business Growth `$99/month` (1,200 minutes, 10 named staff, 1 location), and Business Scale `$249/month` (3,000 minutes, 30 named staff, 3 locations). Copy each recurring **Price ID** (`price_...`), not the Product ID (`prod_...`).
2. Copy the sandbox secret key (`sk_test_...`) into the local `.env` as `STRIPE_SECRET_KEY`. Do not put it in an `EXPO_PUBLIC_*` variable.
3. Choose the API version shown for your Stripe account in Workbench and place that exact value in `STRIPE_API_VERSION`.
4. Add a Stripe webhook endpoint in Workbench for `https://avello.easytapgo.app/api/billing?action=stripe-webhook`. Subscribe it to `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, and `charge.refunded`. Copy its signing secret (`whsec_...`) into `STRIPE_WEBHOOK_SECRET`. Use the endpoint-specific sandbox secret.
5. Set `AVELLO_BUSINESS_ORIGIN=https://avello.easytapgo.app`, `AVELLO_BILLING_ENV=sandbox`, `AVELLO_BILLING_ENABLED=1`, and `AVELLO_METERED_SPEECH_ENABLED=1` locally and in Vercel Preview. Configure the Stripe secret, webhook secret, API version, and full product binding JSON as **Preview-only** server variables. Business owners sign in, choose any plan, and enter a card in Stripe Checkout to begin the 14-day trial. The card is collected at signup; Stripe cancels at trial end if no usable payment method remains. After 14 days Stripe begins monthly billing at the selected price. Cancel before the trial ends to avoid a charge. A trial is offered once per business account; changing plan later does not restart it. The signed Stripe webhook enables access, and the selected monthly minute, staff, and location limits apply.

Add approved bindings to `AVELLO_BILLING_PRODUCTS` as a compact JSON array. Replace the three `price_...` examples with the Price IDs created in Stripe:

```json
[
  {"plan":"business_starter","channel":"stripe","environment":"sandbox","interval":"monthly","country":"US","currency":"USD","amountMinor":4900,"product":"price_STARTER","approved":true},
  {"plan":"business_growth","channel":"stripe","environment":"sandbox","interval":"monthly","country":"US","currency":"USD","amountMinor":9900,"product":"price_GROWTH","approved":true},
  {"plan":"business_scale","channel":"stripe","environment":"sandbox","interval":"monthly","country":"US","currency":"USD","amountMinor":24900,"product":"price_SCALE","approved":true}
]
```

`country` must match the business account's country. The webhook verifies the actual Stripe price, currency, amount, and account metadata before granting access. Checkout completion by itself does not grant access. Test with Stripe's documented test card `4242 4242 4242 4242`, a future expiry, and any CVC.

## Personal subscriptions with RevenueCat and store sandboxes

1. Create the app records in App Store Connect and Google Play Console using Speakira's existing bundle/application ID `com.speakira.interpreter`. Public store release is not required for sandbox testing. Create matching monthly and annual subscription products on both stores and connect the apps and products to RevenueCat.
2. Create a RevenueCat entitlement (for example `avello_personal`) and a `consumer` offering containing the six personal plan packages. Set the package product IDs to the exact store product IDs. Suggested prices from the current catalog are Plus `$5.99/month` or `$49.99/year`, Pro `$12.99/month` or `$99.99/year`, and Max `$24.99/month` or `$199.99/year`. Store product metadata is authoritative; confirm pricing before sale.
3. Put the RevenueCat **Apple public SDK key** and **Google public SDK key** in `EXPO_PUBLIC_REVENUECAT_APPLE_KEY` and `EXPO_PUBLIC_REVENUECAT_GOOGLE_KEY` for the matching development build. Keep the RevenueCat **secret API key** in server-only `REVENUECAT_SECRET_API_KEY`. Set `EXPO_PUBLIC_REVENUECAT_CONSUMER_OFFERING=consumer`.
4. In RevenueCat, configure the webhook to `https://avello.easytapgo.app/api/billing?action=revenuecat-webhook` and set the same long random authorization value in its Authorization header and the server-only `REVENUECAT_WEBHOOK_AUTHORIZATION` variable. The webhook invalidates cached subscription state; the server verifies the customer's current subscription with RevenueCat before restoring access.
5. Add approved product bindings for every Apple/Google product and interval to the same `AVELLO_BILLING_PRODUCTS` array. Each binding uses the exact RevenueCat/store product identifier, the appropriate `channel` (`apple` or `google`), `environment:"sandbox"`, country, currency, amount in minor units, and `approved:true`. Example for one product:

```json
{"plan":"plus","channel":"apple","environment":"sandbox","interval":"monthly","country":"US","currency":"USD","amountMinor":599,"product":"avello_plus_monthly","approved":true}
```

Repeat for all Apple and Google products. Apple and Google may use different product IDs. Use actual identifiers from the stores, not the illustrative ID above.

Real Apple/Google purchase sheets need an installed iOS/Android development or store testing build; Expo Go cannot complete real store purchases. Add your Apple Sandbox tester and Google Play license tester, and use the corresponding test build. RevenueCat's Test Store can help test paywall behavior before store setup, but this app's current server verification path is configured for Apple and Google store receipts; use platform sandboxes for end-to-end entitlement verification.

## Enable Preview testing

For a business website test, configure Stripe, all three approved sandbox bindings, `DATABASE_URL`, and the OpenAI speech settings above. To test personal purchases too, first configure RevenueCat, both store products, their approved bindings, and the mobile SDK keys. Set these in local `.env`/`apps/mobile/.env` and Vercel **Preview** only. Keep Production billing disabled. Then run:

```powershell
npm run business:check
npm test
npm run build
```

Redeploy the Vercel Preview after updating its environment variables. First test personal purchases from an installed development build; test business checkout on the Preview website. Confirm both grant access only after the corresponding signed provider verification succeeds. Do not add any server secret to the mobile EAS public environment, commit `.env`, or enable Production billing for sandbox products.

## Values still needed

The local configuration and Vercel Preview still need your Stripe test secret, webhook signing secret, Stripe API version, and the three real approved Stripe Price IDs. Personal store testing separately needs the RevenueCat server secret, Apple and Google public SDK keys, and store product bindings. The Stripe Price IDs and Apple/Google product IDs must be created in the Stripe, App Store Connect, and Play Console dashboards and mapped in RevenueCat. Add secrets directly to local `.env` or `apps/mobile/.env` as appropriate, and Vercel Preview settings; never send secret values in chat. Product IDs and exact prices can be shared without credentials if you want help validating the binding JSON.
