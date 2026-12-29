public static class Standalone
{
    // Upgrade imported installation accounts once and invalidate old cookies.
    public static async Task Open(WebApplication app)
    {
        using var scope = app.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<LedgerDb>();
        await using var tx = await db.Database.BeginTransactionAsync();
        await db.Exec($"delete from local_sessions");
        foreach (var row in await db.Rows($"select login from local_users where not disabled and password_hash is null for update"))
        {
            var login = row.Str("login");
            Require(login is "hse" or "editor" or "consultant" or "auditor", "ACCOUNT_MIGRATION");
            var hash = Identity.Password(login, Secret(login.ToUpperInvariant()+"_PASS"));
            await db.Exec($"update local_users set password_hash={hash} where login={login}");
        }
        await tx.CommitAsync();
    }
    record FirstUse(string Password,string AuditorPassword);
    public static void Routes(WebApplication app)
    {
        app.MapGet("/setup",async(LedgerDb db)=> new {required=(await db.Rows($"select id from local_users where login='hse' and password_hash is null and disabled")).Count>0});
        app.MapPost("/setup",async(FirstUse setup,LedgerDb db)=>{
            Require(setup.AuditorPassword!=setup.Password,"SEPARATE_PASSWORDS");
            await using var tx=await db.Database.BeginTransactionAsync();
            Require((await db.Rows($"select id from local_users where login='hse' and password_hash is null and disabled for update")).Count==1,"ALREADY_CONFIGURED",409);
            foreach(var (name,password) in new[]{("hse",setup.Password),("auditor",setup.AuditorPassword)}){
                var hash=Identity.Password(name,password);
                Require(await db.Exec($"update local_users set password_hash={hash},disabled=false where login={name} and disabled and password_hash is null")==1,"ALREADY_CONFIGURED",409);
            }
            await tx.CommitAsync();
            return Results.Ok();
        });
        // One private worker per desktop. Expired leases survive process restarts.
        app.MapGet("/internal/next",async Task<IResult>(LedgerDb db)=>{
            foreach(var org in await db.Rows($"select due_orgs() id")){
                await using var tx=await db.Database.BeginTransactionAsync();
                await db.Scope(org.Id(),true);
                await db.Exec($"update jobs set status='DEAD',lease_id=null where status in ('READY','LEASED') and due_at<=now() and attempt>=5");
                var row=(await db.Rows($"select id from jobs where status in ('READY','LEASED') and due_at<=now() order by due_at limit 1 for update")).FirstOrDefault();
                if(row!=null){
                    await db.Exec($"update jobs set status='READY',lease_id=null,due_at=now()+interval '10 seconds' where id={row.Id()}");
                    await tx.CommitAsync();
                    return Results.Ok(new {org=org.Id(),id=row.Id()});
                }
                await tx.CommitAsync();
            }
            return Results.NoContent();
        });
    }

    public static void Configure(WebApplication app)
    {
        var resources=Path.Combine(AppContext.BaseDirectory,"ui");
        var files=new Microsoft.Extensions.FileProviders.PhysicalFileProvider(resources);
        app.Use(async(ctx,next)=>{
            var path=ctx.Request.Path;
            var internalJob=path.StartsWithSegments("/internal");
            var provided=ctx.Request.Headers[internalJob?"X-Worker":"X-Desktop"].ToString();
            if(!CryptographicOperations.FixedTimeEquals(Hash(provided),Hash(Secret(internalJob?"WORKER_KEY":"DESKTOP_TOKEN")))){
                ctx.Response.StatusCode=403;return;
            }
            ctx.Response.Headers["X-Content-Type-Options"]="nosniff";
            ctx.Response.Headers["Referrer-Policy"]="no-referrer";
            ctx.Response.Headers["Content-Security-Policy"]="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
            if(path.StartsWithSegments("/api",out var rest)){
                if(rest.StartsWithSegments("/internal")){ctx.Response.StatusCode=404;return;}
                ctx.Request.Path=rest;
            }else if(path=="/")ctx.Request.Path="/index.html";
            await next();
        });
        app.UseStaticFiles(new StaticFileOptions{FileProvider=files});
        app.UseRouting();
        Routes(app);
    }
}
