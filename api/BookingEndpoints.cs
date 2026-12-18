using System.Security.Claims;
using MongoDB.Driver;
using static Http;

public static class BookingEndpoints
{
    public static void Map(RouteGroupBuilder api)
    {
        var att = api.MapGroup("/bookings").RequireAuthorization("attendee");

        att.MapPost("", async (BookReq r, ClaimsPrincipal u, Db db) =>
        {
            if (r.Quantity is < 1 or > 10) return Err("You can book 1 to 10 tickets at a time");
            var now = DateTime.UtcNow;

            // THE CAPACITY RULE.
            // A single conditional update: "decrement Remaining by N only if Remaining >= N".
            // MongoDB applies updates to one document atomically, so when many attendees race for
            // the last tickets, only the requests that still fit match the filter; the rest get null.
            var ev = await db.Events.FindOneAndUpdateAsync(
                e => e.Id == r.EventId && !e.Cancelled && e.Date > now &&
                     e.TicketTypes.Any(t => t.Id == r.TicketTypeId && t.Remaining >= r.Quantity),
                Builders<Event>.Update.Inc("TicketTypes.$.Remaining", -r.Quantity).Inc(e => e.Version, 1));
            if (ev is null) return Err("Sorry, there aren't enough tickets left", 409);

            var type = ev.TicketTypes.First(t => t.Id == r.TicketTypeId);
            var booking = new Booking
            {
                EventId = ev.Id,
                EventTitle = ev.Title,
                EventDate = ev.Date,
                AttendeeId = u.Id(),
                AttendeeName = u.Name(),
                TicketTypeId = type.Id,
                TicketTypeName = type.Name,
                Quantity = r.Quantity,
                Total = type.Price * r.Quantity,
                Tickets = Enumerable.Range(0, r.Quantity).Select(_ => new Ticket()).ToList(),
            };
            await db.Bookings.InsertOneAsync(booking);
            // Cancellation can race the insert after the event inventory was reserved.
            if (await db.Events.Find(e => e.Id == ev.Id && e.Cancelled).AnyAsync())
            {
                await db.Bookings.UpdateOneAsync(b => b.Id == booking.Id,
                    Builders<Booking>.Update.Set(b => b.EventCancelled, true));
                return Err("The organizer cancelled this event", 409);
            }
            return Results.Ok(booking);
        });

        att.MapGet("/mine", async (ClaimsPrincipal u, Db db) =>
        {
            var rows = await db.Bookings.Find(b => b.AttendeeId == u.Id()).SortByDescending(b => b.CreatedAt).ToListAsync();
            // Keep historical prices, but display the latest schedule, title and status.
            var ids = rows.Select(b => b.EventId).Distinct().ToArray();
            var events = (await db.Events.Find(e => ids.Contains(e.Id)).ToListAsync()).ToDictionary(e => e.Id);
            foreach (var row in rows)
            {
                if (!events.TryGetValue(row.EventId, out var current)) continue;
                row.EventTitle = current.Title;
                row.EventDate = current.Date;
                row.EventCancelled = current.Cancelled;
            }
            return Results.Ok(rows);
        });

        att.MapPost("/{id}/cancel", async (string id, ClaimsPrincipal u, Db db) =>
        {
            var now = DateTime.UtcNow;
            var owned = await db.Bookings.Find(b => b.Id == id && b.AttendeeId == u.Id()).FirstOrDefaultAsync();
            if (owned is null || !await db.Events.Find(e => e.Id == owned.EventId && !e.Cancelled && e.Date > now).AnyAsync())
                return Err("Only upcoming active bookings can be cancelled");
            // Flip Cancelled atomically first, so the tickets are returned to the pool exactly once.
            var booking = await db.Bookings.FindOneAndUpdateAsync(
                b => b.Id == id && b.AttendeeId == u.Id() && !b.Cancelled && !b.EventCancelled && !b.Tickets.Any(t => t.CheckedIn),
                Builders<Booking>.Update.Set(b => b.Cancelled, true));
            if (booking is null) return Err("This booking can't be cancelled");

            await db.Events.UpdateOneAsync(
                e => e.Id == booking.EventId && e.TicketTypes.Any(t => t.Id == booking.TicketTypeId),
                Builders<Event>.Update.Inc("TicketTypes.$.Remaining", booking.Quantity).Inc(e => e.Version, 1));
            return Results.NoContent();
        });
    }
}
