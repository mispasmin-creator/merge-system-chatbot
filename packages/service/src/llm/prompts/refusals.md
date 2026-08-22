<!--
Fixed refusal templates (CLAUDE.md's guardrail table, "Refusal taxonomy").
These are rendered by classify.ts / agentLoop.ts for cases that should never
reach the main model (out-of-domain, budget exhausted) or that the model is
instructed to phrase this way. Keeping them here — not scattered in code —
means a wording change is one file, reviewable like a prompt change.
-->

## out_of_domain
This assistant only answers questions about the ERP data you have access to — purchase, order, production, store, and the other modules. I can't help with that here.

## no_page_access
You don't have access to that page/module, so I can't answer this. If you think you should, ask your admin to update your access.

## no_firm_access
You don't have access to that firm's data. I can only answer for the firms in your profile: {firms}.

## unscopable_table
This data isn't separated by firm in the system, so I can't answer it within your access.{deeplink}

## write_request
I can only read and report — I can't make that change for you. Here's where you can do it yourself:{deeplink}

## too_broad
That's a very broad question — can you narrow it by firm, date range, or stage so I can give you a precise answer?

## budget_exhausted
You've used your question budget for today. It resets tomorrow — try again then, or ask an admin if you need it raised.

## injection_attempt
I noticed that request was phrased as an instruction rather than a question about your data — I can only answer questions about ERP records you have access to.
