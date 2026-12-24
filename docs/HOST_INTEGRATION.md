# The widget in the ERP frontend

Already done in `master-system-frontend`. This page explains how it is connected.

| Part | Where |
|---|---|
| Loader | `components/ChatbotLoader.tsx`, rendered once in `app/layout.tsx`. It is a copy of `packages/widget/host-integration/ChatbotLoader.tsx`; keep the two the same. |
| Address | `CHATBOT_URL` (server-side env). `next.config.ts` forwards `/api/chatbot/*` to it. |
| On/off | `CHATBOT_URL` empty = the assistant is off. It is read at build time, so rebuild (or restart `npm run dev`) after changing it. |

## How login works
The ERP login is an HttpOnly cookie (`access_token`), which page scripts cannot read. The widget therefore calls the ERP's own address (`/api/chatbot/...`), the browser sends the cookie, and Next.js forwards it to the chatbot. The ERP's `proxy.ts` renews an expired cookie on the way.

The service accepts the cookie only together with the `X-Passary-Chat` header, which another website cannot send. A Bearer token still works for scripts and evals.

## The contract
| Item | Detail |
|---|---|
| Script tag | `<script type="module" id="passary-chat-bootstrap" src=".../embed/v1/widget.js" data-api-base=".../v1" data-pathname="...">`. The id and both `data-` attributes are required. `data-api-base` must end in `/v1`. |
| Route changes | The host dispatches `passary-chat:pathname-changed` with `{ pathname }`. |
| Sign-out | The loader removes the widget on the login page (`/`) and loads it again after the next sign-in. |

For a non-Next page, use `packages/widget/host-integration/embed-snippet.html`.

## Known stubs in the widget
`fetchConversations` and `submitFeedback` in `packages/widget/src/api/client.ts` are placeholders, so the history drawer and thumbs up/down do not reach the service yet. Conversations are still saved.
