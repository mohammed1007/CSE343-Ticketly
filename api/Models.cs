using MongoDB.Bson;
using MongoDB.Driver;

// ---------- Stored documents (one MongoDB collection each) ----------

public class User
{
    public string Id { get; set; } = Db.NewId();
    public string Name { get; set; } = "";
    public string Email { get; set; } = "";
    public string PasswordHash { get; set; } = "";
    public string Role { get; set; } = ""; // "organizer" | "attendee"
}

public class Event
{
    public string Id { get; set; } = Db.NewId();
    public string OrganizerId { get; set; } = "";
    public string OrganizerName { get; set; } = "";
    public string Title { get; set; } = "";
    public string Description { get; set; } = "";
    public string Category { get; set; } = "";
    public DateTime Date { get; set; }
    public string Venue { get; set; } = "";
    public string? ImageUrl { get; set; }
    public bool Cancelled { get; set; }
    public List<TicketType> TicketTypes { get; set; } = [];
    public int Version { get; set; } // bumped on every write; used for optimistic concurrency when editing
}

public class TicketType
{
    public string Id { get; set; } = Db.NewId();
    public string Name { get; set; } = "";
    public decimal Price { get; set; }
    public int Quantity { get; set; }  // capacity set by the organizer
    public int Remaining { get; set; } // decremented atomically when booking
}

public class Booking
{
    public string Id { get; set; } = Db.NewId();
    public string EventId { get; set; } = "";
    public string EventTitle { get; set; } = "";
    public DateTime EventDate { get; set; }
    public bool EventCancelled { get; set; }
    public string AttendeeId { get; set; } = "";
    public string AttendeeName { get; set; } = "";
    public string TicketTypeId { get; set; } = "";
    public string TicketTypeName { get; set; } = "";
    public int Quantity { get; set; }
    public decimal Total { get; set; }
    public bool Cancelled { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public List<Ticket> Tickets { get; set; } = [];
}

public class Ticket
{
    public string Code { get; set; } = Guid.NewGuid().ToString("N"); // encoded in the QR code
    public bool CheckedIn { get; set; }
}

public class Comment
{
    public string Id { get; set; } = Db.NewId();
    public string EventId { get; set; } = "";
    public string UserName { get; set; } = "";
    public string Text { get; set; } = "";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class Rating
{
    public string Id { get; set; } = ""; // "{eventId}:{userId}" so each attendee has one rating per event
    public string EventId { get; set; } = "";
    public int Stars { get; set; }
}

public class Flag
{
    public string Id { get; set; } = ""; // "{fromId}:{targetId}:{eventId}" so a flag can't be repeated
    public string TargetUserId { get; set; } = "";
    public string EventId { get; set; } = "";
    public string Reason { get; set; } = "";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class Image
{
    public string Id { get; set; } = Db.NewId();
    public string ContentType { get; set; } = "";
    public byte[] Data { get; set; } = [];
}

// ---------- Request bodies ----------

public record RegisterReq(string Name, string Email, string Password, string Role);
public record LoginReq(string Email, string Password, string Role);
public record EventReq(string Title, string Description, string Category, DateTime Date, string Venue, string? ImageUrl, List<TicketTypeReq> TicketTypes);
public record TicketTypeReq(string? Id, string Name, decimal Price, int Quantity);
public record BookReq(string EventId, string TicketTypeId, int Quantity);
public record CodeReq(string Code);
public record TextReq(string Text);
public record StarsReq(int Stars);
public record FlagReq(string TargetUserId, string EventId, string Reason);

// ---------- Database access ----------

public class Db(IMongoDatabase db)
{
    public static string NewId() => ObjectId.GenerateNewId().ToString();

    public IMongoCollection<User> Users => db.GetCollection<User>("users");
    public IMongoCollection<Event> Events => db.GetCollection<Event>("events");
    public IMongoCollection<Booking> Bookings => db.GetCollection<Booking>("bookings");
    public IMongoCollection<Comment> Comments => db.GetCollection<Comment>("comments");
    public IMongoCollection<Rating> Ratings => db.GetCollection<Rating>("ratings");
    public IMongoCollection<Flag> Flags => db.GetCollection<Flag>("flags");
    public IMongoCollection<Image> Images => db.GetCollection<Image>("images");

    public async Task CreateIndexes()
    {
        var unique = new CreateIndexOptions { Unique = true };
        // The same email may hold one organizer and one attendee account.
        await Users.Indexes.CreateOneAsync(new CreateIndexModel<User>(Builders<User>.IndexKeys.Ascending(u => u.Email).Ascending(u => u.Role), unique));
        await Bookings.Indexes.CreateOneAsync(new CreateIndexModel<Booking>(Builders<Booking>.IndexKeys.Ascending("Tickets.Code"), unique));
        await Bookings.Indexes.CreateOneAsync(new CreateIndexModel<Booking>(Builders<Booking>.IndexKeys.Ascending(b => b.EventId)));
        await Events.Indexes.CreateOneAsync(new CreateIndexModel<Event>(Builders<Event>.IndexKeys.Ascending(e => e.Date)));
    }

    public Task<bool> HasBooking(string eventId, string attendeeId) =>
        Bookings.Find(b => b.EventId == eventId && b.AttendeeId == attendeeId && !b.Cancelled).AnyAsync();

    public Task<bool> OwnsEvent(string eventId, string organizerId) =>
        Events.Find(e => e.Id == eventId && e.OrganizerId == organizerId).AnyAsync();
}
