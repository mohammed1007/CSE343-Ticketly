using System.Security.Claims;
using System.Text.RegularExpressions;
using MongoDB.Bson;
using MongoDB.Driver;
using static Http;

public static class EventEndpoints
{
    public static void Map(RouteGroupBuilder api)
    {
        // ---------- Public: browsing ----------

        api.MapGet("/events", async (Db db, string? q, string? category, DateTimeOffset? from, DateTimeOffset? to) =>
        {
            var f = Builders<Event>.Filter;
            var filter = f.Eq(e => e.Cancelled, false) & f.Gte(e => e.Date, from is { } start && start.UtcDateTime > DateTime.UtcNow ? start.UtcDateTime : DateTime.UtcNow);
            if (to is not null) filter &= f.Lte(e => e.Date, to.Value.UtcDateTime);
            if (!string.IsNullOrWhiteSpace(category)) filter &= f.Eq(e => e.Category, category);
            if (!string.IsNullOrWhiteSpace(q))
            {
                var rx = new BsonRegularExpression(Regex.Escape(q.Trim()), "i");
                filter &= f.Regex(e => e.Title, rx) | f.Regex(e => e.Description, rx) | f.Regex(e => e.Venue, rx);
            }
            return await db.Events.Find(filter).SortBy(e => e.Date).ToListAsync();
        });

        api.MapGet("/events/{id}", async (string id, Db db) =>
        {
            var ev = await db.Events.Find(e => e.Id == id).FirstOrDefaultAsync();
            if (ev is null) return Results.NotFound();
            var stars = await db.Ratings.Find(r => r.EventId == id).Project(r => r.Stars).ToListAsync();
            var organizerFlags = await db.Flags.CountDocumentsAsync(x => x.TargetUserId == ev.OrganizerId);
            return Results.Ok(new { @event = ev, rating = stars.Count > 0 ? stars.Average() : (double?)null, ratingCount = stars.Count, organizerFlags });
        });

        api.MapGet("/images/{id}", async (string id, Db db) =>
            await db.Images.Find(i => i.Id == id).FirstOrDefaultAsync() is { } img ? Results.File(img.Data, img.ContentType) : Results.NotFound());

        // ---------- Organizer only ----------

        var org = api.MapGroup("").RequireAuthorization("organizer");

        org.MapPost("/images", async (IFormFile file, Db db) =>
        {
            if (file.Length == 0 || file.ContentType is not ("image/jpeg" or "image/png" or "image/webp") || file.Length > 5_000_000) return Err("Please upload a JPEG, PNG or WebP up to 5 MB");
            using var stream = new MemoryStream();
            await file.CopyToAsync(stream);
            var img = new Image { ContentType = file.ContentType, Data = stream.ToArray() };
            await db.Images.InsertOneAsync(img);
            return Results.Ok(new { url = $"/api/images/{img.Id}" });
        }).DisableAntiforgery();

        org.MapGet("/events/mine", (ClaimsPrincipal u, Db db) =>
            db.Events.Find(e => e.OrganizerId == u.Id()).SortByDescending(e => e.Date).ToListAsync());

        org.MapPost("/events", async (EventReq r, ClaimsPrincipal u, Db db) =>
        {
            if (Validate(r) is { } error) return Err(error);
            var ev = new Event { OrganizerId = u.Id(), OrganizerName = u.Name() };
            Apply(ev, r);
            ev.TicketTypes = r.TicketTypes
                .Select(t => new TicketType { Name = t.Name.Trim(), Price = t.Price, Quantity = t.Quantity, Remaining = t.Quantity })
                .ToList();
            await db.Events.InsertOneAsync(ev);
            return Results.Ok(ev);
        });

        org.MapPut("/events/{id}", async (string id, EventReq r, ClaimsPrincipal u, Db db) =>
        {
            if (Validate(r) is { } error) return Err(error);
            var ev = await db.Events.Find(e => e.Id == id && e.OrganizerId == u.Id()).FirstOrDefaultAsync();
            if (ev is null) return Results.NotFound();
            if (ev.Cancelled) return Err("Cancelled events can't be edited");

            // Capacity can change, but never below what has already been sold.
            var types = new List<TicketType>();
            foreach (var t in r.TicketTypes)
            {
                var old = ev.TicketTypes.FirstOrDefault(o => o.Id == t.Id);
                if (t.Id != null && old is null) return Err("Ticket types changed. Reload the event.", 409);
                var sold = old is null ? 0 : old.Quantity - old.Remaining;
                if (t.Quantity < sold) return Err($"{t.Name}: {sold} tickets are already sold");
                types.Add(new TicketType { Id = old?.Id ?? Db.NewId(), Name = t.Name.Trim(), Price = t.Price, Quantity = t.Quantity, Remaining = t.Quantity - sold });
            }
            if (ev.TicketTypes.Any(o => o.Remaining < o.Quantity && types.All(t => t.Id != o.Id)))
                return Err("Ticket types with sold tickets can't be removed");

            // Optimistic concurrency: the replace only succeeds if no booking touched the event since we read it.
            var readVersion = ev.Version;
            Apply(ev, r);
            ev.TicketTypes = types;
            ev.Version++;
            var result = await db.Events.ReplaceOneAsync(e => e.Id == id && e.Version == readVersion, ev);
            return result.ModifiedCount == 1 ? Results.Ok(ev) : Err("Tickets were booked while you were editing. Please try again.", 409);
        });

        org.MapPost("/events/{id}/cancel", async (string id, ClaimsPrincipal u, Db db) =>
        {
            var result = await db.Events.UpdateOneAsync(e => e.Id == id && e.OrganizerId == u.Id(),
                Builders<Event>.Update.Set(e => e.Cancelled, true).Inc(e => e.Version, 1));
            if (result.MatchedCount == 0) return Results.NotFound();
            await db.Bookings.UpdateManyAsync(b => b.EventId == id, Builders<Booking>.Update.Set(b => b.EventCancelled, true));
            return Results.NoContent();
        });

        org.MapGet("/events/{id}/bookings", async (string id, ClaimsPrincipal u, Db db) =>
        {
            if (!await db.OwnsEvent(id, u.Id())) return Results.NotFound();
            var bookings = await db.Bookings.Find(b => b.EventId == id).SortByDescending(b => b.CreatedAt).ToListAsync();
            var attendeeIds = bookings.Select(b => b.AttendeeId).Distinct();
            var flags = (await db.Flags.Find(Builders<Flag>.Filter.In(x => x.TargetUserId, attendeeIds)).ToListAsync())
                .GroupBy(x => x.TargetUserId).ToDictionary(g => g.Key, g => g.Count());
            return Results.Ok(bookings.Select(b => new { booking = b, attendeeFlags = flags.GetValueOrDefault(b.AttendeeId) }));
        });

        // Check-in: flip exactly one unused ticket to used, atomically, so a ticket can't be scanned in twice.
        org.MapPost("/events/{id}/checkin", async (string id, CodeReq r, ClaimsPrincipal u, Db db) =>
        {
            if (!await db.OwnsEvent(id, u.Id())) return Results.NotFound();
            if (!await db.Events.Find(e => e.Id == id && !e.Cancelled).AnyAsync())
                return Err("This event was cancelled", 409);
            if (string.IsNullOrWhiteSpace(r.Code)) return Err("Enter a ticket code");
            var code = r.Code.Trim();
            var booking = await db.Bookings.FindOneAndUpdateAsync(
                b => b.EventId == id && !b.Cancelled && !b.EventCancelled && b.Tickets.Any(t => t.Code == code && !t.CheckedIn),
                Builders<Booking>.Update.Set("Tickets.$.CheckedIn", true));
            if (booking is not null) return Results.Ok(new { booking.AttendeeName, booking.TicketTypeName });

            var exists = await db.Bookings.Find(b => b.EventId == id && b.Tickets.Any(t => t.Code == code)).AnyAsync();
            return Err(exists ? "This ticket was already used or its booking was cancelled" : "No ticket with this code for this event");
        });
    }

    static string? Validate(EventReq r)
    {
        if (string.IsNullOrWhiteSpace(r.Title) || string.IsNullOrWhiteSpace(r.Venue) || string.IsNullOrWhiteSpace(r.Category))
            return "Title, category and venue are required";
        if (r.Date.ToUniversalTime() <= DateTime.UtcNow) return Err("Choose a future date");
        if (r.TicketTypes is null || r.TicketTypes.Count == 0) return "Add at least one ticket type";
        if (r.TicketTypes.Any(t => t is null || string.IsNullOrWhiteSpace(t.Name) || t.Price < 0 || t.Quantity < 1))
            return "Every ticket type needs a name, a price of 0 or more and a quantity of at least 1";
        var ids = r.TicketTypes.Where(t => t.Id != null).Select(t => t.Id).ToList();
        if (ids.Distinct().Count() != ids.Count) return "Duplicate ticket type ID";
        if (r.TicketTypes.Any(t => t.Price > 100000000 || decimal.Round(t.Price, 2) != t.Price))
            return "Prices must be at most 100000000 with up to two decimal places";
        return null;
    }

    static void Apply(Event ev, EventReq r)
    {
        ev.Title = r.Title.Trim();
        ev.Description = r.Description?.Trim() ?? "";
        ev.Category = r.Category;
        ev.Date = r.Date.ToUniversalTime();
        ev.Venue = r.Venue.Trim();
        ev.ImageUrl = r.ImageUrl;
    }
}
