using System.Security.Claims;
using System.Text;
using Microsoft.IdentityModel.Tokens;
using MongoDB.Bson;
using MongoDB.Bson.Serialization;
using MongoDB.Bson.Serialization.Serializers;
using MongoDB.Driver;

// Store money as a real decimal in MongoDB (the default would be a string).
BsonSerializer.RegisterSerializer(new DecimalSerializer(BsonType.Decimal128));

var builder = WebApplication.CreateBuilder(args);
var config = builder.Configuration;

var mongo = new MongoClient(config["MONGO_URL"] ?? "mongodb://localhost:27017");
builder.Services.AddSingleton(new Db(mongo.GetDatabase("ticketing")));
builder.Services.AddSingleton<CommentSummarizer>();

var signingKey = config["JWT_KEY"];
if (signingKey != null && Encoding.UTF8.GetByteCount(signingKey) < 32)
    throw new InvalidOperationException("JWT_KEY must contain at least 32 bytes");
Tokens.Key = new SymmetricSecurityKey(signingKey == null
    ? System.Security.Cryptography.RandomNumberGenerator.GetBytes(32)
    : Encoding.UTF8.GetBytes(signingKey));
builder.Services.AddAuthentication().AddJwtBearer(o =>
{
    o.MapInboundClaims = false;
    o.TokenValidationParameters = new()
    {
        IssuerSigningKey = Tokens.Key,
        ValidateIssuer = false,
        ValidateAudience = false,
        NameClaimType = "name",
        RoleClaimType = "role",
    };
});
builder.Services.AddAuthorizationBuilder()
    .AddPolicy("organizer", p => p.RequireRole("organizer"))
    .AddPolicy("attendee", p => p.RequireRole("attendee"));

var app = builder.Build();
await app.Services.GetRequiredService<Db>().CreateIndexes();

var api = app.MapGroup("/api");
AuthEndpoints.Map(api);
EventEndpoints.Map(api);
BookingEndpoints.Map(api);
FeedbackEndpoints.Map(api);

app.Run();

public static class Http
{
    public static IResult Err(string message, int status = 400) => Results.Json(new { error = message }, statusCode: status);
    public static string Id(this ClaimsPrincipal user) => user.FindFirstValue("sub")!;
    public static string Name(this ClaimsPrincipal user) => user.FindFirstValue("name")!;
}
