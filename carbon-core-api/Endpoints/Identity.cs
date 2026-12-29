using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Caching.Memory;
using OtpNet;

public static class Identity
{
    public static readonly Guid Owner = Guid.Parse("30000000-0000-0000-0000-000000000002");
    public static bool Business(Guid id) => id!=Guid.Parse("20000000-0000-0000-0000-000000000001")
        && id!=Guid.Parse("20000000-0000-0000-0000-000000000002");
    static readonly PasswordHasher<string> Hasher = new(Microsoft.Extensions.Options.Options.Create(
        new PasswordHasherOptions { IterationCount=220000 }));
    static readonly MemoryCache Cache = new(new MemoryCacheOptions{SizeLimit=5000});
    record Credentials(string Name,string Password,string? Code,string? Recovery=null,string? Ticket=null,bool ResetPassword=false);
    record Setup(string Password,string? Code,string? NewPassword);
    public static Guid User(HttpContext ctx) => Guid.TryParse(ctx.User.FindFirstValue(ClaimTypes.NameIdentifier),out var id)
        ? id : throw new Failure(401,"LOGIN_REQUIRED");
    static Guid Session(HttpContext ctx)=>Guid.Parse(ctx.User.FindFirstValue("sid")!);
    public static bool Strong(HttpContext ctx)=>ctx.User.HasClaim("mfa","yes");

    public static string Password(string name,string? value)
    {
        Require(value is {Length:>=15 and <=128} && !string.IsNullOrWhiteSpace(value),"PASSWORD_LENGTH");
        return Hasher.HashPassword(name,value!);
    }
    static bool Matches(JsonNode? account,string? password)
    {
        if(account==null || password is not {Length:>0 and <=128}) return false;
        var name=account.Str("login");
        if(account["password_hash"]!=null)
            return Hasher.VerifyHashedPassword(name,account.Str("password_hash"),password)!=PasswordVerificationResult.Failed;
        return !LocalStore.Enabled && name is ("hse" or "editor" or "auditor" or "consultant")
            && CryptographicOperations.FixedTimeEquals(Hash(password),Hash(Secret(name.ToUpperInvariant()+"_PASS")));
    }
    static void Limit(string name)
    {
        lock(Cache)
        {
            foreach(var key in new[]{"global","login:"+name})
            {
                var count=Cache.Get<int>(key);
                Require(count<(key=="global"?100:8),"TOO_MANY_ATTEMPTS",429);
                Cache.Set(key,count+1,new MemoryCacheEntryOptions().SetAbsoluteExpiration(TimeSpan.FromMinutes(2)).SetSize(1));
            }
        }
    }
    static string Wrap(byte[] secret,Guid user)
    {
        var data=new byte[28+secret.Length];
        RandomNumberGenerator.Fill(data.AsSpan(0,12));
        using var aes=new AesGcm(Convert.FromHexString(Secret("MFA_KEY")),16);
        aes.Encrypt(data.AsSpan(0,12),secret,data.AsSpan(28),data.AsSpan(12,16),user.ToByteArray());
        return Convert.ToBase64String(data);
    }
    static byte[] Unwrap(string packed,Guid user)
    {
        var data=Convert.FromBase64String(packed);
        var plain=new byte[data.Length-28];
        using var aes=new AesGcm(Convert.FromHexString(Secret("MFA_KEY")),16);
        aes.Decrypt(data.AsSpan(0,12),data.AsSpan(28),data.AsSpan(12,16),plain,user.ToByteArray());
        return plain;
    }
    static long Check(byte[] key,string? code)
    {
        long step=0;
        Require(code is {Length:6} && new Totp(key).VerifyTotp(code,out step,new VerificationWindow(1,0)),"INVALID_OTP",401);
        return step;
    }
    public static async Task Validate(CookieValidatePrincipalContext ctx)
    {
        var db=ctx.HttpContext.RequestServices.GetRequiredService<LedgerDb>();
        if(!Guid.TryParse(ctx.Principal?.FindFirstValue("sid"),out var sid)
          || !Guid.TryParse(ctx.Principal?.FindFirstValue(ClaimTypes.NameIdentifier),out var id)
          || (await db.Rows($"""
             select s.id from local_sessions s join local_users u on u.id=s.subject
             where s.id={sid} and s.subject={id} and valid_until>now() and not u.disabled
             and (s.strong or u.otp is null)
          """)).Count==0)ctx.RejectPrincipal();
    }
    static async Task Issue(HttpContext ctx,LedgerDb db,Guid user,string name,bool strong)
    {
        var sid=Guid.NewGuid();
        await db.Exec($"delete from local_sessions where valid_until<=now()");
        await db.Exec($"insert into local_sessions values({sid},{user},{strong},now()+interval '8 hours')");
        await ctx.SignInAsync("session",new ClaimsPrincipal(new ClaimsIdentity([
            new Claim(ClaimTypes.Name,name),new Claim(ClaimTypes.NameIdentifier,user.ToString()),
            new Claim("sid",sid.ToString()),new Claim("mfa",strong?"yes":"no")],"session")));
    }
    public static void Routes(WebApplication app)
    {
        app.MapPost("/login",async(Credentials body,HttpContext ctx,LedgerDb db)=>{
            var name=(body.Name??"").Trim().ToLowerInvariant();
            Require(name.Length is >0 and <=64,"INVALID_LOGIN",401);
            Limit(name);
            // Count failed attempts outside the login transaction, including across desktop restarts.
            var attempts=await db.Database.SqlQuery<int>($"""
                insert into login_limits as l (subject,attempts,valid_until)
                select id,1,now()+interval '2 minutes' from local_users where login={name} and not disabled
                on conflict(subject) do update set
                  attempts=case when l.valid_until<=now() then 1 else least(9,l.attempts+1) end,
                  valid_until=case when l.valid_until<=now() then excluded.valid_until else l.valid_until end
                returning attempts as "Value"
                """).ToListAsync();
            Require(attempts.Count==0 || attempts[0]<=8,"TOO_MANY_ATTEMPTS",429);
            await using var tx=await db.Database.BeginTransactionAsync();
            var user=(await db.Rows($"select * from local_users where login={name} and not disabled for update")).FirstOrDefault();
            var recovering=!string.IsNullOrEmpty(body.Recovery);
            Require(user!=null && ((recovering && body.ResetPassword) || Matches(user,body.Password)),"INVALID_LOGIN",401);
            var id=user!.Id();
            bool strong=user!["otp"]!=null;
            if(recovering){
                Require(id==Owner && strong && body.Recovery!.Length==24,"INVALID_LOGIN",401);
                var digest=Hash(body.Recovery!.ToUpperInvariant());
                Require((await db.Rows($"select subject from recovery_codes where subject={id} and digest={digest}")).Count==1,"INVALID_LOGIN",401);
                string audit;
                if(body.ResetPassword){
                    // Losing a password still requires the paired device and a recovery code.
                    var step=Check(Unwrap(user.Str("otp"),id),body.Code);
                    var password=Password(name,body.Password);
                    Require(await db.Exec($"update local_users set password_hash={password},last_step={step} where id={id} and last_step<{step}")==1,"INVALID_OTP",401);
                    audit="password_recovered";
                }else{
                    // Keep the original device valid until its replacement has been verified.
                    if(body.Ticket==null){
                        ctx.Response.Headers.CacheControl="no-store";
                        var ticket=Convert.ToHexString(RandomNumberGenerator.GetBytes(24));
                        var key=RandomNumberGenerator.GetBytes(20);
                        Cache.Set("pair:"+ticket+Convert.ToHexString(digest),key,new MemoryCacheEntryOptions().SetAbsoluteExpiration(TimeSpan.FromMinutes(5)).SetSize(1));
                        return Results.Ok(new { ticket, secret=Base32Encoding.ToString(key) });
                    }
                    Require(body.Ticket.Length==48,"INVALID_LOGIN",401);
                    var pending="pair:"+body.Ticket+Convert.ToHexString(digest);
                    var key2=Cache.Get<byte[]>(pending)??throw new Failure(410,"SETUP_EXPIRED");
                    var step=Check(key2,body.Code);
                    await db.Exec($"update local_users set otp={Wrap(key2,id)},last_step={step} where id={id}");
                    Cache.Remove(pending);
                    audit="device_replaced";
                }
                await db.Exec($"delete from recovery_codes where subject={id} and digest={digest}");
                await db.Exec($"delete from local_sessions where subject={id}");
                await db.Exec($"insert into security_events(subject,event) values({id},{audit})");
            }else if(strong){
                Require(!string.IsNullOrEmpty(body.Code),"MFA_REQUIRED",401);
                var step=Check(Unwrap(user.Str("otp"),id),body.Code);
                Require(await db.Exec($"update local_users set last_step={step} where id={id} and last_step<{step}")==1,"INVALID_OTP",401);
            }
            await db.Exec($"delete from login_limits where subject={id}");
            await Issue(ctx,db,id,name,strong);
            await tx.CommitAsync();
            Cache.Remove("login:"+name);
            return Results.Ok();
        });
        app.MapPost("/logout",async(HttpContext ctx,LedgerDb db)=>{
            if(ctx.User.Identity?.IsAuthenticated==true)await db.Exec($"delete from local_sessions where id={Session(ctx)}");
            await ctx.SignOutAsync("session");
        });
        app.MapPost("/security/{action}",async(string action,Setup body,HttpContext ctx,LedgerDb db)=>{
            var user=User(ctx);
            var name=ctx.User.Identity!.Name!;
            Limit(name);
            await using var tx=await db.Database.BeginTransactionAsync();
            var account=await db.One($"select * from local_users where id={user} for update");
            Require(Matches(account,body.Password),"BAD_PASSWORD",403);
            if(action=="codes"){
                Require(user==Owner && Strong(ctx) && account["otp"]!=null,"MFA_REQUIRED",403);
                var codes=Enumerable.Range(0,10).Select(_=>Convert.ToHexString(RandomNumberGenerator.GetBytes(12))).ToArray();
                await db.Exec($"delete from recovery_codes where subject={user}");
                foreach(var code in codes)
                    await db.Exec($"insert into recovery_codes(subject,digest) values({user},{Hash(code)})");
                await db.Exec($"insert into security_events(subject,event) values({user},'codes_issued')");
                await tx.CommitAsync();
                ctx.Response.Headers.CacheControl="no-store";
                return Results.Ok(new { codes });
            }
            if(action=="password"){
                Require(Strong(ctx),"MFA_REQUIRED",403);
                Require(body.NewPassword!=body.Password,"PASSWORD_UNCHANGED");
                await db.Exec($"update local_users set password_hash={Password(name,body.NewPassword)} where id={user}");
            }else{
                Require(account["otp"]==null,"ALREADY_ENROLLED",409);
                var pending="setup:"+Session(ctx);
                if(action=="start"){
                    var key=RandomNumberGenerator.GetBytes(20);
                    Cache.Set(pending,key,new MemoryCacheEntryOptions().SetAbsoluteExpiration(TimeSpan.FromMinutes(5)).SetSize(1));
                    return Results.Ok(new { secret=Base32Encoding.ToString(key) });
                }
                Require(action=="confirm","NOT_FOUND",404);
                var secret=Cache.Get<byte[]>(pending)??throw new Failure(410,"SETUP_EXPIRED");
                var step=Check(secret,body.Code);
                Require(body.NewPassword!=null && body.NewPassword!=body.Password,"PASSWORD_UNCHANGED");
                var password=Password(name,body.NewPassword);
                await db.Exec($"update local_users set otp={Wrap(secret,user)},last_step={step},password_hash={password} where id={user}");
                Cache.Remove(pending);
            }
            await db.Exec($"delete from local_sessions where subject={user}");
            await Issue(ctx,db,user,name,action=="confirm"||Strong(ctx));
            await tx.CommitAsync();
            Cache.Remove("login:"+name);
            return Results.Ok();
        });
    }
}
