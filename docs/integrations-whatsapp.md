# WhatsApp alerts and daily brief

TraceIQ sends alerts and the daily brief to WhatsApp through Meta's
[WhatsApp Cloud API](https://developers.facebook.com/documentation/business-messaging/whatsapp).
People connect by sending a one-time code to one number that you own. Until every variable below is
set, WhatsApp shows as "not set up" and nothing else changes.

Meta charges you for each alert and brief. See
[Meta's pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing).

## 1. Create the Meta app

1. In [Meta for Developers](https://developers.facebook.com/apps), create an app for your business and add WhatsApp.
2. Add a phone number that is used only for TraceIQ, and a payment method.
3. Create a system user in Meta Business settings, give it the app and the WhatsApp account, and generate
   a token with `whatsapp_business_messaging`. The token on the app's setup page is temporary.

A new account can message 250 people in 24 hours outside an open conversation. Verifying your business
is one way to raise that.

## 2. Create the two templates

WhatsApp only allows approved templates outside 24 hours of a person's last message. In WhatsApp
Manager, create both with category **Utility** and language **English** (`en`). The names and the number
of variables must match exactly. For another language, set `WHATSAPP_TEMPLATE_LANGUAGE` to its code.

### `traceiq_alert`

```text
TraceIQ alert: {{1}}

{{2}}

You asked TraceIQ to send this project's alerts to this chat. Reply STOP to end messages.
```

Samples: `Checkout failures`, and `"payment_failed" count is 42, above 30.`

### `traceiq_brief`

```text
Your {{1}} TraceIQ brief for {{2}}:

{{3}}

You asked TraceIQ to send this project's brief to this chat. Reply STOP to end messages.
```

Samples: `daily`, `My shop`, and `Events are up 24% today. 1,320 events · 412 visitors.`

You can add a **Visit website** button with a fixed URL, such as `https://traceiq.run/dashboard/alerts`.
Don't use a variable in the button's URL.

Meta decides the final category. If it makes the brief a Marketing template, each one costs more.

## 3. Set the variables

| Variable | Value |
|---|---|
| `WHATSAPP_ACCESS_TOKEN` | The system user's token |
| `WHATSAPP_PHONE_NUMBER_ID` | The number's id from the app's WhatsApp page, not the number itself |
| `WHATSAPP_NUMBER` | The number people message, with country code |
| `WHATSAPP_APP_SECRET` | The app secret, under App settings → Basic |
| `WHATSAPP_VERIFY_TOKEN` | A long random string you choose |
| `WHATSAPP_TEMPLATE_LANGUAGE` | Optional. Defaults to `en` |

Restart the API.

## 4. Connect the webhook

In the app's WhatsApp configuration, set the callback URL to
`https://<your-api>/v1/integrations/whatsapp/webhook` and the verify token to `WHATSAPP_VERIFY_TOKEN`.
Subscribe to the **messages** field. Every request is checked against the app secret.

## 5. Try it

Open **Alerts → Daily brief → Connect WhatsApp** and send the message. You should get a confirmation,
then a first brief. If only the confirmation arrives, a template is not approved or its name, language or
variables differ; the API log has Meta's reason.

## Limits and opting out

- On TraceIQ Cloud an organization can send 30 messages a month on Free and 300 on Pro. Self-hosted has no limit.
- STOP ends messages to that person for every project. Only they can undo it, by replying START or connecting again.
- Groups and questions to Ask TraceIQ are not supported on WhatsApp.
