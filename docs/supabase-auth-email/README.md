# Sending Supabase Auth emails through Resend

Supabase Auth sends the sign-up confirmation, password reset, magic link, invite and change-email
messages. Out of the box it uses Supabase's own mail server, which is meant for testing: it allows
only a handful of emails an hour, so once real people sign up, some of them never get their email.

This guide points Supabase at Resend (which already sends our alerts and digests from
`traceiq.run`) and swaps in TraceIQ-branded templates. Nothing in the code changes; it is all
Supabase and Resend dashboard settings.

## 1. Resend: a sending key

The `traceiq.run` domain is already verified in Resend (alerts go out from `alerts@traceiq.run`),
so SPF and DKIM are in place.

1. In Resend, open **API Keys → Create API Key**.
2. Name it `supabase-auth`, permission **Sending access**, domain **traceiq.run**.
3. Copy the key (it starts with `re_`). You only see it once.

Use a separate key from the API's `RESEND_API_KEY`, so either can be revoked without breaking the
other.

## 2. Supabase: custom SMTP

In the Supabase dashboard for the production project: **Authentication → Emails → SMTP Settings**,
turn on **Enable custom SMTP**, then:

| Field | Value |
|---|---|
| Sender email | `no-reply@traceiq.run` |
| Sender name | `TraceIQ` |
| Host | `smtp.resend.com` |
| Port | `465` |
| Username | `resend` |
| Password | the `re_…` key from step 1 |
| Minimum interval between emails | leave the default (60 seconds per user) |

Save.

## 3. Supabase: raise the email rate limit

**Authentication → Rate Limits → Rate limit for sending emails.** With custom SMTP on, this starts
at 30 an hour for the whole project. Set it to what Resend's plan allows: on Resend's free plan
(100 emails a day) about 50 an hour is the ceiling; on a paid plan, 300 or more an hour is fine.

## 4. Supabase: redirect URLs

**Authentication → URL Configuration.**

- **Site URL:** `https://traceiq.run`
- **Redirect URLs**, add if missing:
  - `https://traceiq.run/auth/callback**` (password reset and GitHub/GitLab sign-in)
  - `https://traceiq.run/auth/login**` (sign-up confirmation)

Links in the emails only send people to URLs on this list.

## 5. Supabase: the TraceIQ templates

**Authentication → Emails → Templates.** For each template, set the subject and paste the whole
file into **Message body** (switch to the source/HTML view if the editor shows one), then save.

| Template | Subject | File |
|---|---|---|
| Confirm signup | `Confirm your TraceIQ email` | [confirm-signup.html](confirm-signup.html) |
| Invite user | `You've been invited to TraceIQ` | [invite-user.html](invite-user.html) |
| Magic link | `Your TraceIQ sign-in link` | [magic-link.html](magic-link.html) |
| Change email address | `Confirm your new TraceIQ email` | [change-email.html](change-email.html) |
| Reset password | `Reset your TraceIQ password` | [reset-password.html](reset-password.html) |
| Reauthentication | `Your TraceIQ confirmation code` | [reauthentication.html](reauthentication.html) |

Keep the `{{ .ConfirmationURL }}`, `{{ .Email }}`, `{{ .NewEmail }}`, `{{ .Token }}` and
`{{ .SiteURL }}` placeholders exactly as written: Supabase fills them in. The confirmation link must
stay `{{ .ConfirmationURL }}` so it keeps the `redirect_to` the dashboard asks for.

The templates match the look of our own emails (TraceIQ blue `#245beb`, same fonts and footer).

## 6. Test it

1. In a private window, open `https://traceiq.run/auth/forgot-password` and request a reset for
   your own address.
2. The email should arrive from **TraceIQ &lt;no-reply@traceiq.run&gt;** in the new design, and the
   button should take you to the reset page.
3. In Resend, **Emails** (or **Logs**) shows the message as delivered. If it isn't there, Supabase
   didn't reach Resend: recheck the SMTP host, port and key.
4. Sign up with a new address (e.g. `you+test@yourdomain`) to check the confirmation email.

If emails land in spam, add a DMARC record for `traceiq.run` in DNS (Resend's domain page shows a
suggested one), e.g. `v=DMARC1; p=none; rua=mailto:dmarc@traceiq.run`.

## Using Resend's own templates instead

SMTP sends the HTML that Supabase holds, so Resend's dashboard templates aren't used this way;
the templates above are the TraceIQ design pasted into Supabase. If we later want the emails
rendered by our API (shared components with alerts, per-user language, a log in TraceIQ), Supabase's
**Send Email** auth hook can call an API endpoint that renders the email and sends it through the
existing `EmailService`. That is a code change; SMTP is the right first step.
