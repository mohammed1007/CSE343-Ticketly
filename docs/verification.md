# Ticketly verification — 21 December 2026

Run from the repository root against a disposable local stack with the API on 5080, attendee on 3000, organizer on 3001 and the model ready. Browser tests require existing Playwright and Chromium. The tests create synthetic users, uploaded images, bookings, flags and feedback. Events are cancelled during cleanup. Records persist in MongoDB.

| Command | Result | Evidence |
| --- | --- | --- |
| node tests/integration.mjs | Passed | 72 mixed requests sold 17 Floor tickets. Concurrent edits, sales and duplicate cancellation reconciled to 40 of 40 tickets across both tiers. |
| node tests/bonus.mjs camera | Passed | Checkout via attendee UI, inventory update, simulated camera reading the wallet QR, duplicate rejection and wallet refresh. |
| node tests/bonus.mjs summary | Passed | Local model output mentioned both music and entrance queues. |
| node tests/submission-qa.mjs | Passed | Both role forms, logout and login, PNG upload by API and display in browser, text/category/date filters, other-organizer denial, attendee report, UI comments and AI summary, no-show timing and duplicate reports, and cancellation in the wallet API. |

The no-show test waits for its event to start. Run on an idle stack with synchronized clocks. The AI keyword check is a smoke test. Review generated text for accuracy.

## Limits

The capacity checks exercise normal concurrent requests. A process crash between the event and booking writes could leave capacity unavailable. Crash recovery and ambiguous retries require separate verification.

For physical QR verification, show a fresh wallet QR on one device and use the organizer scanner on another over HTTPS. Verify that the first scan succeeds, a second is rejected and the refreshed wallet shows check-in. Physical capture and public deployment were not tested in this run.
