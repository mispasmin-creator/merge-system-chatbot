# Adding the widget to the ERP frontend

The ERP frontend (Next.js, `app/<system>/page.tsx`) loads the widget with one small component. A ready-to-copy version is in `packages/widget/host-integration/ChatbotLoader.tsx`.

## Steps
1. Copy `ChatbotLoader.tsx` into the frontend (e.g. `components/ChatbotLoader.tsx`).
2. Render it once in `app/layout.tsx`, inside `<body>`:
   ```tsx
   import ChatbotLoader from "@/components/ChatbotLoader";
   // ...
   <body>{children}<ChatbotLoader /></body>
   ```
3. Add to the frontend's env: `NEXT_PUBLIC_CHATBOT_URL=https://chat.example.com` (no trailing slash, no `/v1`).
4. In the chatbot's `.env.production`, set `CORS_ORIGINS` to the frontend's origin and `FRONTEND_BASE_URL` to its URL.
5. Adjust `HIDDEN_ON` in the loader if your login route is not `/login`.

For a non-Next page, use `packages/widget/host-integration/embed-snippet.html`.

## The contract (what the widget expects from the host)
| Item | Detail |
|---|---|
| Script tag | `<script type="module" id="passary-chat-bootstrap" src=".../embed/v1/widget.js" data-api-base=".../v1" data-pathname="...">`. The id and the two `data-` attributes are required. `data-api-base` must end in `/v1`. |
| Login token | The widget reads `passary_token` (and `passary_user`) from localStorage, then sessionStorage. The host never passes it in. |
| Route changes | Host dispatches `passary-chat:pathname-changed` with `{ pathname }`. |
| Deep links | Reserved: the widget can dispatch `passary-chat:navigate` with `{ system, hashPath }` (host navigates to `/<system>#<hashPath>`), but it does not show clickable record links yet, so the event is not sent today. Handling it in the host now means links work as soon as the widget adds them. |
| Logout | Widget stops when the token disappears; the loader also destroys it and removes the script tag. |

## Local trial without the real frontend
`bun --filter widget dev` serves a preview page. It needs a token in `localStorage` under `passary_token` (a JWT signed with your `JWT_SECRET` for a real `login` id) and the service running on port 5100.

## Known stubs in the widget
`fetchConversations` and `submitFeedback` in `packages/widget/src/api/client.ts` are placeholders, so the history drawer and thumbs up/down do not hit the backend yet. Conversations are still saved by the service.
