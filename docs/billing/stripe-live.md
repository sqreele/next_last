# Stripe backend configuration

The backend supports `STRIPE_MODE=test` (the default) and `STRIPE_MODE=live`.
No frontend keys or changes are needed for the existing Stripe-hosted invoice flow.
Do not paste secret keys into source code or chat. Supply them through the backend
runtime environment / secret manager. This change does not enable live billing.

```dotenv
STRIPE_MODE=live
STRIPE_SECRET_KEY=sk_live_REPLACE_IN_BACKEND
STRIPE_PUBLISHABLE_KEY=pk_live_REPLACE_IN_BACKEND
STRIPE_WEBHOOK_SECRET=whsec_REPLACE_WITH_LIVE_ENDPOINT_SECRET
```

The publishable key is optional for the hosted invoice flow; if supplied, it must
match the selected mode. Live startup requires a secret key and webhook secret.
The existing `BILLING_ISSUER_*` settings or saved Admin issuer must be complete.
Set `FRONTEND_BASE_URL` to the production HTTPS site. Restart/recreate backend
processes after changing environment variables. Do not simply replace keys on
running billing traffic: prepare the matching provider bindings first.

## Prepare Stripe Live

Activate the Stripe account and confirm payment/payout eligibility in Stripe.
Enable PromptPay. Create an active THB monthly recurring price of **60000 satang
(600 baht)**. Create one Customer with metadata `tenant_id` matching the Company.
Prepare one separate subscription per Property with:

- The same Customer and quantity 1 of the 600-baht monthly price.
- `collection_method=send_invoice`, PromptPay payment method, no VAT or discounts.
- Metadata `tenant_id`, `property_id`, `billing_model=property_individual_v1`.
- The agreed trial end, if applicable. Creating subscriptions can generate
  invoices; review timing in Stripe before creating them.

Test IDs cannot be used with Live credentials. Preserve old invoice history;
never rewrite finalized bill totals or delete business data to switch modes.
During a maintenance window with billing traffic paused, configure Live backend
credentials and bind the prepared contracts. The following command validates all
Company Properties and defaults to a **dry run**. Substitute actual identifiers:

```bash
python manage.py bind_property_stripe_contracts \
  --tenant-id TENANT_ID --customer-id cus_LIVE \
  --binding PROPERTY_SIAM=sub_LIVE_SIAM \
  --binding PROPERTY_CHINATOWN=sub_LIVE_CHINATOWN \
  --amount-minor 60000
```

Repeat with `--apply` only after reviewing the dry run. This updates local
bindings and imports the latest invoices; it never creates provider contracts,
charges, refunds or cancels subscriptions. Paid imported invoices may trigger
normal receipt emails. It preserves historical documents and removes the former
shared subscription binding so refresh does not query its Test ID in Live mode.
Old paid invoice allocations do not grant access to replacement Property contracts.
Historical Test invoices remain historical documents; do not pay them using Live
credentials. The command is for the existing independent Property billing model.

The optional Company quantity billing feature remains behind
`COMPANY_BILLING_ENABLED`; its catalog setup also supports the configured mode.
Its existing catalog is never overwritten automatically. A different-mode
catalog requires a separate reviewed catalog migration.

## Webhook and verification

Register a Live HTTPS endpoint for `/api/v1/billing/webhooks/stripe/` and configure
its own signing secret in the backend. Subscribe to:

- `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`
- `invoice.created`, `invoice.finalized`, `invoice.paid`, `invoice.payment_failed`
- `invoice.voided`, `invoice.marked_uncollectible`
- `credit_note.created`, `credit_note.updated`, `credit_note.voided`, `charge.refunded`
- `checkout.session.completed` if using the legacy card checkout flow

Verify proxy routing delivers requests to the Django endpoint. Align the endpoint
API version with the installed Stripe SDK and confirm signature validation.
Events and authoritative subscriptions/invoices/prices must match `STRIPE_MODE`.

Run the read-only provider check with the selected backend credentials:

```bash
python manage.py check_stripe_readiness
```

This verifies issuer configuration, the presence of a webhook secret, and current
provider bindings. It does **not** certify account activation, webhook delivery,
payouts, email delivery or payment success. Before reopening billing traffic,
verify a complete authorized Live payment: correct 600-baht invoice, signed
webhook, exact Property access, receipt PDF/email and duplicate-event handling.
PromptPay requires the customer to scan and pay each invoice; it cannot debit
future months automatically.

To revert before taking Live payments, restore the previous environment and
review/restore the recorded prior bindings together. Reverting only API keys is
insufficient once bindings have changed. Do not restore stale billing state after
real payments without reconciling those payments.
