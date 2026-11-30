# Email delivery confirmation — step-by-step setup

Do **Part 1 (Resend)** first. It takes about three minutes and covers every
email the fallback provider sends. **Part 2 (SES)** is longer because AWS
routes events through SNS rather than posting them directly, and SES is the
primary provider — so Part 2 is the one that covers most of your mail.

Until this is configured, nothing breaks: every email simply reads
**"Sent, delivery unconfirmed"** on the recruiter pages. You just don't get
bounce detection.

**Replace `www.nextlevelhub.xyz` below with your actual production domain if
it differs.**

---

## Part 1 — Resend (3 minutes)

### 1. Create the webhook endpoint

1. Go to **https://resend.com/webhooks**
2. Click **Add Endpoint**
3. **Endpoint URL** — paste exactly:
   ```
   https://www.nextlevelhub.xyz/api/webhooks/email/resend
   ```
4. Under **Events to listen for**, tick these four and nothing else:
   - `email.delivered`
   - `email.bounced`
   - `email.complained`
   - `email.delivery_delayed`

   Leave `email.sent`, `email.opened` and `email.clicked` unticked. The app
   ignores them, and ticking them just means it gets woken up to do nothing.
5. Click **Add**

### 2. Copy the signing secret

On the endpoint you just created, find **Signing Secret** and click to
reveal/copy it. It looks like:

```
whsec_AbCdEf123456...
```

### 3. Put the secret in Vercel

1. Go to your Vercel project → **Settings** → **Environment Variables**
2. **Add New**:
   - **Key**: `RESEND_WEBHOOK_SECRET`
   - **Value**: the `whsec_…` string
   - **Environments**: tick **Production** (add Preview too if you test there)
3. **Save**

### 4. Redeploy

Environment variables only reach the running app on a new deployment.

- Vercel → **Deployments** → the latest one → **⋯** → **Redeploy**

Or just push any commit.

### 5. Check it works

1. Resend → your endpoint → there's a **Send test event** button. Use it.
2. You should see a **200** response in the endpoint's delivery log.
   - **401** → the secret in Vercel doesn't match, or you haven't redeployed
   - **503** → `RESEND_WEBHOOK_SECRET` isn't set in the environment that's
     serving production

> **Why it returns 503 instead of just accepting unsigned requests:** an
> unverified webhook endpoint is a public API for marking any email as
> bounced. That's worse than having no delivery data at all — you'd stop
> chasing a candidate who received everything fine.

---

## Part 2 — SES (15 minutes)

Three resources, in this order: an SNS topic → an SES configuration set that
publishes to it → an HTTPS subscription pointing back at the app.

**Do everything in the same AWS region as your `AWS_REGION` env var.** The
region selector is top-right in the console. If the topic and the SES
identity are in different regions, nothing will arrive and there is no error
message telling you why.

### 1. Create the SNS topic

1. AWS Console → search **SNS** → **Topics** → **Create topic**
2. **Type**: **Standard** (not FIFO — FIFO can't do HTTPS subscriptions)
3. **Name**: `ses-delivery-events`
4. Leave everything else default → **Create topic**
5. Keep this tab open; you'll need the topic.

### 2. Create the SES configuration set

1. AWS Console → **Amazon SES** → **Configuration sets** →
   **Create set**
2. **Name**: `nlh-default`
3. Leave the rest default → **Create set**

### 3. Point the configuration set at the topic

1. Open `nlh-default` → **Event destinations** tab → **Add destination**
2. **Event types** — tick exactly these four:
   - **Delivery**
   - **Hard bounces** (and **Soft bounces** if offered separately)
   - **Complaints**
   - **Delivery delays**

   Do **not** tick Sends, Opens, Clicks, or Rendering failures. The app
   ignores them.
3. **Next** → **Destination type**: **Amazon SNS**
4. **SNS topic**: pick `ses-delivery-events`
5. **Name**: `nlh-sns`
6. **Next** → **Add destination**

### 4. Subscribe the app to the topic

1. Back in **SNS** → **Topics** → `ses-delivery-events` →
   **Create subscription**
2. **Protocol**: **HTTPS**
3. **Endpoint** — paste exactly:
   ```
   https://www.nextlevelhub.xyz/api/webhooks/email/ses
   ```
4. Leave **Enable raw message delivery** **UNCHECKED**. The app reads the SNS
   envelope to verify the signature; raw delivery strips it and every message
   will be rejected as unsigned.
5. **Create subscription**

AWS immediately POSTs a `SubscriptionConfirmation`. The app verifies its
signature and confirms automatically — **no action needed from you**.

Refresh the subscription page after a few seconds. **Status** should read
**Confirmed**.

- Still **Pending confirmation** after a minute? The app didn't accept it.
  Check Vercel → your project → **Logs**, filter for `ses-webhook`. The most
  common causes are a typo'd endpoint URL and raw message delivery being
  left on.

### 5. Tell SES to actually use the configuration set

**This is the step that gets skipped, and skipping it means everything above
looks perfectly configured and reports nothing, forever.** SES emits events
*only* for mail sent under a configuration set.

1. Vercel → **Settings** → **Environment Variables** → **Add New**:
   - **Key**: `SES_CONFIGURATION_SET`
   - **Value**: `nlh-default`
   - **Environments**: **Production**
2. **Save**, then **redeploy** (as in Part 1, step 4).

### 6. Check it works

Send yourself something real — resend an interview invite to your own
address from the recruiter panel.

1. Open that candidate's page in the recruiter panel
2. The **Emails sent** panel should show the invite as **Delivered** within
   a few seconds of arrival

To test a bounce, send an invite to a deliberately dead address at a domain
you control (e.g. `nobody-xyz@yourdomain.com`). It should come back as
**Bounced** with the provider's reason.

> **Do not use AWS's `bounce@simulator.amazonses.com` mailbox simulator for
> this.** It works, but it registers as a real bounce against your account's
> reputation metrics, and SES suspends sending on a high bounce rate.

---

## What you'll see once it's live

On the recruiter interviews list, under the candidate's name:

| Badge | Meaning | What to do |
|---|---|---|
| *(nothing)* | Delivered, or not yet confirmed | Nothing |
| **Email bounced** | Permanently rejected — they never got it | Fix the address, resend |
| **Marked as spam** | Delivered, then reported as spam | Stop emailing them |
| **Delayed** | Receiving server deferring, still retrying | Wait |
| **Email failed to send** | We never reached a provider at all | Resend |

The per-candidate page gets an **Emails sent** panel: every message, when it
went, and the provider's own diagnostic for a bounce — "mailbox full" and a
dead domain call for different responses.

---

## Two deliberate limitations

**"Delivery unconfirmed" is not "not delivered."** A missing webhook means
nobody has told us yet, which happens for the first seconds of every send and
permanently if a provider isn't configured. Claiming a delivered email never
arrived would have you chasing someone who already has it, so the UI keeps
those two states visibly distinct.

**There is no "opened" signal, by design.** It requires an invisible tracking
pixel; a large share of mail clients block images by default, so a real
fraction of people who read your email would show as never having opened it.
That's a privacy cost for a number you'd have to caveat into uselessness.
`Delivered` is the strongest honest answer to "did they get it?"

If you want open tracking anyway, it's a one-line addition on the provider
side — but it's your call to make, not a default I'd set for you.
