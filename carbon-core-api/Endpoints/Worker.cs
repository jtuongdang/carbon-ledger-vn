public static class Worker
{
    record Exclude(string Reason);
    public static void Routes(WebApplication app, RouteGroupBuilder api)
    {
        api.MapPost("/periods/{period:guid}/jobs/{id:guid}/exclude",async(Guid period,Guid id,Exclude input,LedgerDb db)=>{
            db.Allow("HSE_MANAGER");
            Require(!string.IsNullOrWhiteSpace(input.Reason),"REASON_REQUIRED");
            var job=await db.One($"""
                select d.id from jobs j join evidence_documents d on d.id=j.document_id
                join reporting_periods p on p.facility_id=d.facility_id
                where j.id={id} and j.status='DEAD' and p.id={period}
                and not exists(select from calculation_runs r where r.period_id=p.id)
                """);
            await db.Audit("EXCLUDE_FAILED",id,input.Reason,new { period, document=job.Id() });
            return Results.Ok();
        });
        api.MapPost("/jobs/{id:guid}/retry", async (Guid id, LedgerDb db) =>
        {
            db.Allow("EDITOR", "HSE_MANAGER");
            Require(await db.Exec($"update jobs set status='READY',attempt=0,due_at=now(),result=null where id={id} and status='DEAD'") == 1, "JOB_NOT_DEAD", 409);
            await db.Audit("RETRY", id, "Manual retry", new { });
            return Results.Ok();
        });
        app.MapPost("/internal/{org:guid}/{id:guid}/{op}", async (Guid org, Guid id, string op, HttpRequest req, JsonObject body, LedgerDb db, Objects store) =>
        {
            Require(CryptographicOperations.FixedTimeEquals(Hash(req.Headers["X-Worker"].ToString()), Hash(Secret("WORKER_KEY"))), "FORBIDDEN", 403);
            await using var tx = await db.Database.BeginTransactionAsync();
            await db.Scope(org, true);
            var job = await db.One($"select * from jobs where id={id}");
            db.User = job.Id("requested_by");
            if (op == "lease")
            {
                Require(job.Str("status") == "READY", "UNAVAILABLE", 409);
                var lease = Guid.NewGuid();
                await db.Exec($"update jobs set status='LEASED',attempt=attempt+1,lease_id={lease},due_at=now()+interval '120 seconds' where id={id}");
                if (job.Str("kind") == "RENDER")
                {
                    var snapshot = await db.One($"select snapshot from calculation_runs where id={job.Id("run_id")}");
                    var payload = job["payload"]!;
                    payload["snapshot"] = snapshot["snapshot"]!.DeepClone();
                    if (payload["form"]?["prior"] != null)
                    {
                        var prior = payload["form"]!.Id("prior");
                        payload["prior"] = await db.One($"""
                            select id as run, snapshot, encode(checksum,'hex') checksum
                            from calculation_runs where id={prior}
                            """);
                    }
                }
                await tx.CommitAsync();
                return Results.Ok(new { lease, job });
            }
            if (job.Str("status") == "DONE" && op == "result")
            {
                var inbox = await db.One($"select encode(result_hash,'hex') hash from inbox where job_id={id}");
                Require(inbox.Str("hash") == Hex(Hash(Json(body))), "RESULT_CONFLICT", 409);
                return Results.Ok();
            }
            Require(job.Str("status") == "LEASED" && job.Str("lease_id") == body.Str("lease"), "STALE_LEASE", 409);
            if (op == "file")
            {
                var doc = body.Id("document");
                var file = await db.One($"""
                    select *,encode(sha256,'hex') hash from evidence_documents d where d.id={doc} and exists (
                    select 1 from jobs j where j.id={id} and (j.document_id=d.id or exists(
                    select 1 from emission_entries e join activity_evidence a on a.activity_id=e.activity_id
                    where e.run_id=j.run_id and a.document_id=d.id)))
                    """);
                await tx.CommitAsync();
                return Results.File(await store.Read(file), "application/octet-stream");
            }
            Require(op == "result", "UNKNOWN_OPERATION");
            if (body["error"] != null)
            {
                var status = body["permanent"]?.GetValue<bool>() == true ? "DEAD" : "READY";
                await db.Exec($"update jobs set status={status},result={Json(body)}::jsonb,lease_id=null,due_at=now()+interval '5 seconds'*attempt where id={id}");
            }
            else
            {
                if (job.Str("kind") == "EXTRACT")
                {
                    var lines = body["lines"]?.AsArray();
                    Require(lines is { Count: > 0 and <= 2000 }, "INVALID_LINES");
                    foreach (var line in lines!.OfType<JsonObject>())
                    {
                        var score = decimal.Parse(line.Str("confidence"), System.Globalization.CultureInfo.InvariantCulture);
                        string[] flags = line["flags"]!.Deserialize<string[]>()!;
                        await db.Exec($"""
                            insert into proposals(org_id,document_id,extractor_version,line_key,fields,confidence_score,flags)
                            values({org},{job.Id("document_id")},'vn-1',{line.Str("line")},{Json(line)}::jsonb,{score},{flags})
                            """);
                    }
                }
                else await Exports.Save(db, store, job, body);
                await db.Exec($"insert into inbox(org_id,job_id,result_hash) values({org},{id},{Hash(Json(body))})");
                await db.Exec($"update jobs set status='DONE',lease_id=null where id={id}");
                await db.Audit("JOB_DONE", id, job.Str("kind"), new { });
            }
            await tx.CommitAsync();
            return Results.Ok();
        });
    }

}
