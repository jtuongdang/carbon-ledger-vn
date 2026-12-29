using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using System.Security.Claims;
using Npgsql;

var builder = WebApplication.CreateBuilder(args);
var dbConfig=new NpgsqlConnectionStringBuilder{
    Host=LocalStore.Enabled?Secret("PGHOST"):"postgres",Database="carbon",Username="carbon_app",Password=Secret("DB_PASS"),
    Port=LocalStore.Enabled?int.Parse(Secret("PGPORT")):5432};
builder.Services.AddDbContext<LedgerDb>(o=>o.UseNpgsql(dbConfig.ConnectionString));
builder.Services.AddSingleton<Objects>();
if(!LocalStore.Enabled)builder.Services.AddHostedService<Relay>();
else builder.Services.AddDataProtection().UseEphemeralDataProtectionProvider();
builder.Services.AddAuthentication("session").AddCookie("session", o =>
{
    o.Events.OnValidatePrincipal=Identity.Validate;
    o.Cookie.HttpOnly=true;
    o.SlidingExpiration=false;
    o.Cookie.Name = "carbon_session";
    o.Cookie.SameSite = SameSiteMode.Strict;
    o.ExpireTimeSpan = TimeSpan.FromHours(8);
});
builder.WebHost.ConfigureKestrel(options => options.Limits.MaxRequestBodySize = 100_000_000);
var app = builder.Build();
await app.Services.GetRequiredService<Objects>().Init();
app.Use(async (ctx, next) =>
{
    ctx.Response.Headers.CacheControl = "no-store";
    try
    {
        if (ctx.Request.Method != "GET" && ctx.Request.Headers["X-Carbon"] != "1") throw new Failure(403, "HEADER_REQUIRED");
        if (ctx.Request.Method == "POST" && ctx.Request.Headers.TryGetValue("Idempotency-Key", out var key))
        {
            Require(key.ToString().Length is > 0 and <= 128, "INVALID_KEY");
            ctx.Request.EnableBuffering();
            ctx.Items["digest"] = await SHA256.HashDataAsync(ctx.Request.Body);
            ctx.Request.Body.Position = 0;
        }
        await next();
    }
    catch (Exception e) when (!ctx.Response.HasStarted)
    {
        var error = e switch
        {
            Failure f => f,
            PostgresException { SqlState: "23505" or "23P01" } => new Failure(409, "CONFLICT"),
            PostgresException { SqlState: "P0423" } => new Failure(423, "PERIOD_LOCKED"),
            BadHttpRequestException b => new Failure(b.StatusCode, "BAD_REQUEST"),
            FormatException or JsonException or OverflowException => new Failure(422, "INVALID_VALUE"),
            _ => new Failure(500, "SERVER_ERROR")
        };
        if (error.Status == 500) app.Logger.LogError(e, "Request failed");
        ctx.Response.StatusCode = error.Status;
        await ctx.Response.WriteAsJsonAsync(new { code = error.Message });
    }
});
if(LocalStore.Enabled)Standalone.Configure(app);
app.UseAuthentication();
app.MapGet("/health", () => Results.Ok());
Identity.Routes(app);
app.MapGet("/me", async (HttpContext ctx, LedgerDb db) =>
{
    var user = Subject(ctx);
    var clients=await db.Rows($"select * from clients_for({user})");
    foreach(var c in clients)c["business"]=Identity.Business(c.Id());
    return new { user, name=ctx.User.Identity!.Name, strong=Identity.Strong(ctx), clients };
});
var api = app.MapGroup("/v1/orgs/{org:guid}");
api.AddEndpointFilter(async (context, next) =>
{
    var ctx = context.HttpContext;
    var db = ctx.RequestServices.GetRequiredService<LedgerDb>();
    var org = Guid.Parse(ctx.Request.RouteValues["org"]!.ToString()!);
    db.User = Subject(ctx);
    await using var tx = await db.Database.BeginTransactionAsync();
    var late = ctx.GetEndpoint()?.Metadata.GetMetadata<LateLock>() != null;
    await db.Scope(org, !late && (ctx.Request.Method != "GET" || ctx.Request.Path.Value!.Contains("/documents/") || ctx.Request.Path.Value!.Contains("/exports/")));
    db.Role = (await db.One($"select role_code from memberships where subject_id={db.User} and revoked_at is null and expires_at>now()")).Str("role_code");
    Require(!Identity.Business(org)||Identity.Strong(ctx),"MFA_REQUIRED",403);
    var route = ctx.Request.Path.ToString() + ctx.Request.QueryString;
    var key = ctx.Request.Headers["Idempotency-Key"].ToString();
    var digest = ctx.Items["digest"] as byte[];
    if (digest != null)
    {
        var cached = await db.Rows($"""
            select http_status,response,encode(body_hash,'hex') hash from request_keys
            where subject_id={db.User} and route={route} and key={key}
            """);
        if (cached.Count > 0)
        {
            Require(cached[0].Str("hash") == Hex(digest), "IDEMPOTENCY_CONFLICT", 409);
            return Results.Json(cached[0]["response"], statusCode: cached[0]["http_status"]!.GetValue<int>());
        }
    }
    var result = await next(context);
    if (digest != null)
    {
        var status = (result as IStatusCodeHttpResult)?.StatusCode ?? 200;
        var response = (result as IValueHttpResult)?.Value;
        if (status < 300) await db.Exec($"""
            insert into request_keys(org_id,subject_id,route,key,body_hash,http_status,response)
            values({org},{db.User},{route},{key},{digest},{status},{Json(response)}::jsonb)
            """);
    }
    await tx.CommitAsync();
    return result;
});
Operations.Routes(api);
FacilityForms.Routes(api);
ExtensionsApi.Routes(api);
ExtensionExport.Routes(api);
if(LocalStore.Enabled)Exchange.Routes(api);
Companies.Routes(app,api);
Evidence.Routes(api);
Review.Routes(api);
Periods.Routes(api);
Exports.Routes(app, api);
Worker.Routes(app, api);
if(LocalStore.Enabled){
    await Standalone.Open(app);
    app.Urls.Clear();app.Urls.Add("http://127.0.0.1:0");
    await app.StartAsync();
    Console.WriteLine("CARBON_READY "+app.Urls.Single());
    _=Task.Run(async()=>{await Console.In.ReadLineAsync();app.Lifetime.StopApplication();});
    await app.WaitForShutdownAsync();
}else app.Run();

static Guid Subject(HttpContext ctx) => Guid.TryParse(ctx.User.FindFirstValue(ClaimTypes.NameIdentifier), out var user)
    ? user : throw new Failure(401, "LOGIN_REQUIRED");

