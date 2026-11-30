# Email delivery confirmation — one-time setup

The app now records what the email provider says *happened* to each message,
not just that the send was accepted. Until the webhooks below are configured,
every email renders as **"Sent, delivery unconfirmed"** — which is honest and
harmless, but you get no bounce detection.

Why this matters: an accepted send to a typo'd address is a successful API
call and a message that reaches nobody. Before this, that candidate looked
identical to one who got the invite and ignored it.

## Resend (the fallback provider)

1. Resend dashboard → **Webhooks** → **Add Endpoint**
2. URL: `https://www.nextlevelhub.xyz/api/webhooks/email/resend`
3. Subscribe to these events only:
   - `email.delivered`
   - `email.bounced`
   - `email.complained`
   - `email.delivery_delayed`

   (`email.opened` and `email.clicked` are deliberately *not* used — see the
   note on open tracking below.)
4. Copy the signing secret (`whsec_…`) into the Vercel env var
   **`RESEND_WEBHOOK_SECRET`** for Production, then redeploy.

Without that env var the endpoint returns 503 and records nothing. That's
deliberate: an unverified webhook endpoint lets anyone mark any email as
bounced, which is worse than having no delivery data at all — a recruiter
would stop chasing a candidate who received everything fine.

## SES (the primary provider)

SES reports through SNS, so it's two resources rather than one.

1. SNS → **Create topic** → Standard → name it `ses-delivery-events`
2. SES → **Configuration sets** → create one (e.g. `nlh-default`) →
   **Event destinations** → **Add destination**
   - Event types: **Delivery**, **Bounce**, **Complaint**, **Delivery delay**
   - Destination: the SNS topic above
3. SNS topic → **Create subscription**
   - Protocol: **HTTPS**
   - Endpoint: `https://www.nextlevelhub.xyz/api/webhooks/email/ses`
   - AWS immediately POSTs a `SubscriptionConfirmation`; the route verifies
     its signature and confirms automatically. The subscription should flip to
     *Confirmed* within seconds — if it stays *Pending*, check the function
     logs for `[ses-webhook]`.
4. Make SES actually use that configuration set. Either set it as the
   default for the sending identity in the SES console (no code change), or
   pass `ConfigurationSetName` in `sendViaSES`. **Events are not emitted for
   mail sent outside a configuration set**, so skipping this step leaves the
   subscription confirmed and silent.

There is no shared secret for SNS — the message signature is the
authentication, verified against the AWS-hosted signing certificate in
`src/lib/sns-verify.ts`. That module refuses any `SigningCertURL` that isn't
an HTTPS `.pem` on `*.amazonaws.com` *before* fetching it; without that check
an attacker supplies their own certificate, their own signature verifies
against it, and the verification is theatre.

## What you'll see

On the recruiter interviews list, under the candidate's name:

| Badge | Meaning | What to do |
|---|---|---|
| *(nothing)* | Delivered, or not yet confirmed | Nothing |
| **Email bounced** | Permanently rejected — they never got it | Fix the address and resend |
| **Marked as spam** | Delivered, then reported as spam | Stop sending to them |
| **Delayed** | Receiving server deferring, still retrying | Wait |
| **Email failed to send** | We never reached a provider at all | Resend |

The per-candidate page has an **Emails sent** panel with the full history and
the provider's own diagnostic text for a bounce ("mailbox full" vs. a dead
domain demand different actions).

## No open tracking, on purpose

There is deliberately no "opened" signal. It requires a tracking pixel, a
large share of mail clients block images by default, and the resulting
"not opened" would be wrong often enough to have a recruiter chasing people
who had already read the email. A privacy cost for a signal we'd have to
caveat into uselessness. `DELIVERED` is the strongest honest answer to "did
they get it?"
