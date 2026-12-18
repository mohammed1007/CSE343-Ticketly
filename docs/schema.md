# Ticketly database

MongoDB stores seven collections in the ticketing database. TicketType and Ticket are embedded arrays. The arrows represent application references.

```mermaid
erDiagram
    users ||--o{ events : organizes
    users ||--o{ bookings : reserves
    events ||--o{ bookings : receives
    events ||--|{ TicketType : embeds
    bookings ||--|{ Ticket : embeds
    TicketType ||--o{ bookings : selects
    images o|--o{ events : illustrates
    events ||--o{ comments : receives
    events ||--o{ ratings : receives
    events ||--o{ flags : concerns
    users ||--o{ flags : receives
    users {
        string _id PK
        string Name
        string Email
        string Role
        string PasswordHash
    }
    events {
        string _id PK
        string OrganizerId FK
        string OrganizerName
        string Title
        string Description
        string Category
        date Date
        string Venue
        string ImageUrl
        bool Cancelled
        int Version
    }
    TicketType {
        string _id PK
        string Name
        decimal Price
        int Quantity
        int Remaining
    }
    bookings {
        string _id PK
        string EventId FK
        string AttendeeId FK
        string TicketTypeId FK
        string EventTitle
        date EventDate
        bool EventCancelled
        string AttendeeName
        string TicketTypeName
        int Quantity
        decimal Total
        bool Cancelled
        date CreatedAt
    }
    Ticket {
        string Code UK
        bool CheckedIn
    }
    comments {
        string _id PK
        string EventId FK
        string UserName
        string Text
        date CreatedAt
    }
    ratings {
        string _id PK
        string EventId FK
        int Stars
    }
    flags {
        string _id PK
        string TargetUserId FK
        string EventId FK
        string Reason
        date CreatedAt
    }
    images {
        string _id PK
        string ContentType
        binary Data
    }
```

Email and role form a unique pair. Ticket codes have a unique multikey index. Event date and booking event ID support browsing and attendee lookup. Rating IDs combine event and voter. Flag IDs combine reporter, target and event. Comments store a display name snapshot. Image URLs reference /api/images/{id}.

Inventory lives on the event so a single conditional decrement can enforce capacity. Booking snapshots retain purchase prices. The attendee list of personal bookings reads live dates and cancellations. Standalone MongoDB does not make the inventory update and booking insert one transaction. A crash between them can leave held inventory requiring reconciliation.
