using Microsoft.AspNetCore.Identity;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;
using MongoDB.Driver;
using static Http;

public static class Tokens
{
    public static SymmetricSecurityKey Key = null!;

    // Returns what the frontends keep in localStorage: a signed JWT plus the public user info.
    public static object Issue(User u) => new
    {
        token = new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Claims = new Dictionary<string, object> { ["sub"] = u.Id, ["name"] = u.Name, ["role"] = u.Role },
            Expires = DateTime.UtcNow.AddDays(7),
            SigningCredentials = new(Key, SecurityAlgorithms.HmacSha256),
        }),
        user = new { u.Id, u.Name, u.Email, u.Role },
    };
}

public static class AuthEndpoints
{
    static readonly PasswordHasher<User> Hasher = new();

    public static void Map(RouteGroupBuilder api)
    {
        api.MapPost("/auth/register", async (RegisterReq r, Db db) =>
        {
            if (r.Role is not ("organizer" or "attendee")) return Err("Invalid role");
            if (string.IsNullOrWhiteSpace(r.Name) || string.IsNullOrWhiteSpace(r.Email) || !r.Email.Contains('@') || r.Password is null || r.Password.Length < 6)
                return Err("Name, a valid email and a password of at least 6 characters are required");

            var user = new User { Name = r.Name.Trim(), Email = r.Email.Trim().ToLowerInvariant(), Role = r.Role };
            user.PasswordHash = Hasher.HashPassword(user, r.Password);
            try { await db.Users.InsertOneAsync(user); }
            catch (MongoWriteException e) when (e.WriteError.Category == ServerErrorCategory.DuplicateKey)
            {
                return Err("This email is already registered");
            }
            return Results.Ok(Tokens.Issue(user));
        });

        api.MapPost("/auth/login", async (LoginReq r, Db db) =>
        {
            if (string.IsNullOrWhiteSpace(r.Email) || string.IsNullOrEmpty(r.Password)) return Err("Enter email and password");
            var email = r.Email.Trim().ToLowerInvariant();
            var user = await db.Users.Find(u => u.Email == email && u.Role == r.Role).FirstOrDefaultAsync();
            if (user is null || Hasher.VerifyHashedPassword(user, user.PasswordHash, r.Password) == PasswordVerificationResult.Failed)
                return Err("Wrong email or password", 401);
            return Results.Ok(Tokens.Issue(user));
        });
    }
}
