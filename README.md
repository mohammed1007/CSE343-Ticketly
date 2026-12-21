# Ticketly: event ticketing platform

| Service     | URL                    | What it is                                     |
|-------------|------------------------|------------------------------------------------|
| `attendee`  | http://localhost:3000  | React app for attendees (browse, book, rate)   |
| `organizer` | http://localhost:3001  | React app for organizers (events, check-in)    |
| `api`       | http://localhost:5080  | .NET 10 minimal API                            |
| `mongo`     | (internal)             | MongoDB 8                                      |
| `llm`       | (internal)             | llama.cpp server running Qwen2.5-0.5B on CPU   |

```sh
docker compose up --build
```

The first start downloads the ~490 MB summary model into a Docker volume. The rest of the app works while it downloads.

## Layout

```
api/                  .NET 10 minimal API
  Program.cs            wiring: Mongo, JWT auth, route groups
  Models.cs             documents, request records, Db (collections + indexes)
  AuthEndpoints.cs      register / login (JWT, hashed passwords)
  EventEndpoints.cs     browse/search, create/edit/cancel, bookings list, check-in, image upload
  BookingEndpoints.cs   book (capacity rule), my bookings, cancel booking
  FeedbackEndpoints.cs  comments, ratings, flags, AI summary
  CommentSummarizer.cs  calls the local model (OpenAI-compatible endpoint)
attendee/, organizer/ Vite + React apps, with responsive styles based on Pico CSS
  src/api.js            fetch wrapper + useApi hook (identical in both apps)
  src/AuthPage.jsx      login/register (identical in both apps)
```

Each frontend is served by nginx, which also proxies `/api` to the API, so there is no CORS setup.

## The capacity rule (no overselling)

Each ticket type stores `Quantity` (capacity) and `Remaining`. Booking is **one atomic MongoDB update**:

```
filter: { _id: eventId, TicketTypes: { $elemMatch: { Id: typeId, Remaining: { $gte: n } } } }
update: { $inc: { "TicketTypes.$.Remaining": -n } }
```

MongoDB applies a single-document update atomically, so the check and the decrement can't be interleaved. If 50 people race for the last 5 tickets, exactly 5 updates match the filter and the other 45 get `409 Not enough tickets`. There are no locks and no transactions.

Related cases:
- **Cancelling a booking** first flips `Cancelled` from false to true atomically, then gives the tickets back. A booking can't be refunded twice.
- **Editing an event** can't set a quantity below what was sold. It uses optimistic concurrency (a `Version` field that every booking increments), so an edit based on stale numbers is rejected.
- **Check-in** atomically flips one unused ticket to used, so a QR code can't be scanned in twice.

## Flags
- Attendees can flag the organizer of an event they booked (cancelled without notice / misrepresented).
- Organizers can flag attendees who booked their event (no-show).
- Flag counts are shown on the event page (organizer) and in the attendee list (attendee).

## Local development (without Docker for the apps)

```sh
docker compose up -d mongo llm
cd api && LLM_URL=http://localhost:8081 dotnet run --urls http://localhost:5080   # LLM needs `ports: ["8081:8080"]` on the llm service
cd attendee && npm install && npm run dev
```

## Team 47 review

- [MongoDB diagram and consistency notes](docs/schema.md)
- [OpenAPI 3 reference](docs/openapi.json) for all 20 operations. Import into Postman or Swagger Editor. Use a bearer token from login for the matching role.
- [Contribution record](docs/contributions.md) awaiting confirmation from the team.

Set JWT_KEY in a private .env file to a random value of at least 32 bytes for persistent sessions. Without it the API generates a signing key on startup and restarting invalidates existing sessions.

### Verification

Run `node tests/integration.mjs` with Node 22 against a disposable local Compose instance. It creates test accounts, races 16 requests for one ticket, checks duplicate cancellation and QR redemption, edits a sold event and tests feedback and cancellation. Test data remains in MongoDB. The automated suite checks the empty summary response only.

For a full walkthrough, register an organizer at port 3001 and an attendee at port 3000. Create a future event with two tiers and a JPEG, filter by category and date, then book and check the QR in My bookings. Use localhost or HTTPS for the camera, or paste the ticket code. A second scan must fail. Add two comments and request a summary after the model loads. Check the summary against both comments. Cancel the event and refresh My bookings to verify that the QR disappears. No-show reports require an active event that has started and an attendee with no scanned ticket.

See [verification results and test limitations](docs/verification.md) for the full local test sequence.
