using System.Security.Claims;
using MongoDB.Driver;
using static Http;

// Comments, ratings, flags and the AI comment summary.
public static class FeedbackEndpoints
{
    public static void Map(RouteGroupBuilder api)
    {
        api.MapGet("/events/{id}/comments", (string id, Db db) =>
            db.Comments.Find(c => c.EventId == id).SortByDescending(c => c.CreatedAt).ToListAsync());

        var att = api.MapGroup("/events/{id}").RequireAuthorization("attendee");

        att.MapPost("/comments", async (string id, TextReq r, ClaimsPrincipal u, Db db) =>
        {
            if (string.IsNullOrWhiteSpace(r.Text)) return Err("Comment can't be empty");
            if (r.Text.Length > 2000) return Err("Comments are limited to 2000 characters");
            if (!await db.Events.Find(e => e.Id == id).AnyAsync()) return Results.NotFound();
            var comment = new Comment { EventId = id, UserName = u.Name(), Text = r.Text.Trim() };
            await db.Comments.InsertOneAsync(comment);
            return Results.Ok(comment);
        });

        att.MapPut("/rating", async (string id, StarsReq r, ClaimsPrincipal u, Db db) =>
        {
            if (r.Stars is < 1 or > 5) return Err("Rating must be 1 to 5 stars");
            if (!await db.HasBooking(id, u.Id())) return Err("Only attendees with a booking can rate this event", 403);
            var rating = new Rating { Id = $"{id}:{u.Id()}", EventId = id, Stars = r.Stars };
            await db.Ratings.ReplaceOneAsync(x => x.Id == rating.Id, rating, new ReplaceOptions { IsUpsert = true });
            return Results.NoContent();
        });

        att.MapGet("/summary", async (string id, Db db, CommentSummarizer ai) =>
        {
            var comments = await db.Comments.Find(c => c.EventId == id).SortByDescending(c => c.CreatedAt).Limit(200).ToListAsync();
            if (comments.Count == 0) return Results.Ok(new { summary = "There are no comments to summarize yet." });
            return Results.Ok(new { summary = await ai.Summarize(comments.Select(c => c.Text)) });
        });

        // Attendees flag the organizer of an event they booked; organizers flag attendees who booked their event.
        api.MapPost("/flags", async (FlagReq r, ClaimsPrincipal u, Db db) =>
        {
            var ev = await db.Events.Find(e => e.Id == r.EventId).FirstOrDefaultAsync();
            var allowed = ev is not null && (u.IsInRole("attendee")
                ? ev.OrganizerId == r.TargetUserId && await db.HasBooking(ev.Id, u.Id())
                : ev.OrganizerId == u.Id() && await db.HasBooking(ev.Id, r.TargetUserId));
            if (!allowed) return Err("You can't flag this user", 403);
            if (string.IsNullOrWhiteSpace(r.Reason)) return Err("A reason is required");

            if (u.IsInRole("organizer"))
            {
                if (ev!.Cancelled || ev.Date > DateTime.UtcNow || r.Reason != "No-show")
                    return Err("No-shows can only be reported after an active event starts");
                if (await db.Bookings.Find(b => b.EventId == r.EventId && b.AttendeeId == r.TargetUserId &&
                    !b.Cancelled && b.Tickets.Any(t => t.CheckedIn)).AnyAsync())
                    return Err("This attendee has checked in");
            }

            var flag = new Flag { Id = $"{u.Id()}:{r.TargetUserId}:{r.EventId}", TargetUserId = r.TargetUserId, EventId = r.EventId, Reason = r.Reason };
            await db.Flags.ReplaceOneAsync(x => x.Id == flag.Id, flag, new ReplaceOptions { IsUpsert = true });
            return Results.NoContent();
        }).RequireAuthorization();
    }
}
