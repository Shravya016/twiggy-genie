# AI usage log

| Date | Tool | What it did | What a human still needs to check |
| --- | --- | --- | --- |
| 2026-12-25 | Grok 4.7 in Cursor | Implemented Gate A: workspace, Next.js UI, Express API, Prisma schema, seed, auth, eval token, MCP discovery, tests, and local verification. | Confirm the original architecture document if it differs from this Gate A brief. Provide hosting credentials before a live deploy. Review later-gate commerce and Genie work separately. |
| 2026-12-25 | Grok 4.7 in Cursor | Refined onboarding to progressive profile completion: minimal signup, optional name, and unknown versus confirmed diet and allergy state. | Confirm that later Genie flows ask for missing preferences instead of assuming them, especially allergies. |
| 2026-12-27 | Grok 4.7 in Cursor | Finished commerce, MCP, Genie chat, guardrails, evals, live deploy notes, browse-safe cart behavior, catalogue caching, and mobile header fixes. Ran local tests and a 25-intent live eval. | Re-check the live link in an incognito window before submit, keep Render awake, and be ready to explain confirmation IDs, allergen checks, and MCP tool names in the walkthrough. |

The official dataset was copied from the Round 2 archive and was not rewritten. Eval numbers in the README come from the live Render run on 27 Dec 2026.
