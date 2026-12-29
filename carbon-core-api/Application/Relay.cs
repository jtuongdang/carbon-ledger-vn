using StackExchange.Redis;

public class Relay(IServiceScopeFactory services, ILogger<Relay> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        using var redis = await ConnectionMultiplexer.ConnectAsync("redis,abortConnect=false");
        while (!stop.IsCancellationRequested)
        {
            try
            {
                await using var scope = services.CreateAsyncScope();
                var db = scope.ServiceProvider.GetRequiredService<LedgerDb>();
                foreach (var org in await db.Rows($"select due_orgs() id"))
                {
                    await using var tx = await db.Database.BeginTransactionAsync(stop);
                    await db.Scope(org.Id(), true);
                    var jobs = await db.Rows($"""
                        select id,kind,attempt from jobs where status in ('READY','LEASED') and due_at<=now()
                        order by due_at limit 20
                        """);
                    foreach (var job in jobs)
                    {
                        if (job["attempt"]!.GetValue<int>() >= 5)
                        {
                            await db.Exec($"update jobs set status='DEAD',lease_id=null where id={job.Id()}");
                            continue;
                        }
                        await redis.GetDatabase().StreamAddAsync("carbon.v1", "payload", Json(new { v = 1, org = db.Org, id = job.Id(), kind = job.Str("kind") }), maxLength: 5000);
                        await db.Exec($"update jobs set status='READY',lease_id=null,due_at=now()+interval '15 seconds' where id={job.Id()}");
                    }
                    await tx.CommitAsync(stop);
                }
            }
            catch (Exception e) { log.LogWarning(e, "Job relay retry"); }
            await Task.Delay(1000, stop);
        }
    }
}
