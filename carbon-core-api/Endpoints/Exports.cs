public static class Exports
{
    static readonly Dictionary<string, string> Formats = new()
    {
        ["VN06_DOCX"] = "docx",
        ["VN06_XLSX"] = "xlsx",
        ["CBAM_XLSX"] = "xlsx",
        ["EVIDENCE_ZIP"] = "zip"
    };
    const string PreviousTemplate = "vn1";
    const string InventoryTemplate = "vn3";
    static readonly Guid Auditor = Guid.Parse("30000000-0000-0000-0000-000000000004");
    public record Options(string Kind);
    public record Permission(Guid Subject, int Hours, bool AllowOriginal);

    public static async Task Save(LedgerDb db, Objects store, JsonNode job, JsonNode body)
    {
        var bytes = Convert.FromBase64String(body.Str("data"));
        var hash = SHA256.HashData(bytes);
        Require(bytes.AsSpan().StartsWith("PK"u8) && Hex(hash) == body.Str("hash"), "BAD_ARTIFACT");
        var run = job.Id("run_id");
        var payload = job["payload"]!;
        var kind = payload.Str("kind");
        var template = payload["template"]?.GetValue<string>() ?? PreviousTemplate;
        var extension = kind switch {
            "FORM_DOCX" => "docx", "FORM_XLSX" => "xlsx", _ => Formats[kind]
        };
        var key = $"{db.Org}/exports/{run}/{job.Id()}.{extension}";
        var version = await store.Put(key, bytes);
        await db.Exec($"""
            insert into report_exports(org_id,id,run_id,kind,template_version,options_hash,object_key,version_id,sha256,created_by)
            values({db.Org},{job.Id()},{run},{kind},{template},{Hash(kind)},{key},{version},{hash},{job.Id("requested_by")})
            """);
    }

    public static void Routes(WebApplication app, RouteGroupBuilder api)
    {
        api.MapPost("/runs/{id:guid}/exports", async (Guid id, Options body, LedgerDb db) =>
        {
            db.Allow("HSE_MANAGER", "EDITOR");
            if(Identity.Business(db.Org))db.Allow("HSE_MANAGER");
            Require(body.Kind != null && Formats.ContainsKey(body.Kind), "FORMAT");
            var run = await db.One($"select snapshot,encode(checksum,'hex') checksum from calculation_runs where id={id}");
            if (body.Kind == "CBAM_XLSX") Require(run["snapshot"]!["report"]!["allocations"]!.AsArray().Count > 0, "CBAM_INPUT");
            var template = InventoryTemplate;
            await db.Lock();
            var existing = await db.Rows($"""
                select id,status from jobs
                where run_id={id} and payload->>'kind'={body.Kind}
                    and coalesce(payload->>'template',{PreviousTemplate})={template}
                """);
            if (existing.Count > 0) return Results.Ok(existing[0]);
            var job = Guid.NewGuid();
            await db.Enqueue(job, "RENDER", null, id, new { kind = body.Kind, template, run = id, checksum = run.Str("checksum") });
            await db.Audit("EXPORT_REQUEST", id, body.Kind!, new { job, template });
            return Results.Json(new { id = job, status = "READY" }, statusCode: 202);
        });
        api.MapGet("/runs/{id:guid}/exports", (Guid id, LedgerDb db) => db.Rows($"""
            select j.id,j.status,j.payload->>'kind' kind,encode(e.sha256,'hex') hash,j.result->>'error' error,
                   coalesce(e.template_version,j.payload->>'template',{PreviousTemplate}) template,
                   coalesce(j.payload->>'template',{PreviousTemplate})={InventoryTemplate} as current
            from jobs j left join report_exports e on j.id=e.id where j.run_id={id} and not (j.payload ? 'form')
            order by e.created_at desc nulls last,j.due_at desc
            """));
        api.MapGet("/exports/{id:guid}", async (Guid id, LedgerDb db, Objects store) =>
        {
            if(Identity.Business(db.Org)) db.Allow("HSE_MANAGER");
            var file = await db.One($"select *,encode(sha256,'hex') hash from report_exports where id={id}");
            var kind = file.Str("kind");
            var custom = kind is "FORM_DOCX" or "FORM_XLSX" or "SIGNED_PDF";
            if (custom) db.Allow("HSE_MANAGER");
            await db.Audit("DOWNLOAD_EXPORT", id, "Report", new { });
            var template = file.Str("template_version");
            var filename = kind switch {
                "VN06_DOCX" => "Mau-06-Du-thao",
                "VN06_XLSX" => "Mau-06-So-lieu-doi-chieu",
                "CBAM_XLSX" => "CBAM-Doi-chieu-noi-bo",
                "FORM_DOCX" or "FORM_XLSX" => "Du-thao-" + template,
                "SIGNED_PDF" => "Ban-luu-" + template,
                _ => "Goi-bang-chung"
            };
            if (!Identity.Business(db.Org)) filename = "Thu-" + filename;
            if (!custom && template != InventoryTemplate) filename = "Mau-cu-" + filename;
            if (kind == "SIGNED_PDF")
            {
                var revoked = await db.Rows($"""
                    select 1 from audit_logs where action='FORM_WITHDRAW'
                      and (detail->>'body')::jsonb->'detail'->>'file'={id.ToString()}
                    """);
                if (revoked.Count != 0) filename = "Da-thu-hoi-" + filename;
            }
            var extension = kind switch {
                "FORM_DOCX" => "docx", "FORM_XLSX" => "xlsx", "SIGNED_PDF" => "pdf", _ => Formats[kind]
            };
            return Results.File(await store.Read(file), "application/octet-stream", $"{filename}-{id}.{extension}");
        });
        api.MapPost("/runs/{id:guid}/grants", async (Guid id, Permission p, LedgerDb db) =>
        {
            db.Allow("HSE_MANAGER");
            Require(p.Subject == Auditor && p.Hours is > 0 and <= 168, "GRANT_SCOPE");
            await db.One($"select id from calculation_runs where id={id}");
            var grant = Guid.NewGuid();
            await db.Exec($"""
                insert into audit_grants(org_id,id,run_id,subject_id,issued_by,expires_at,allow_original)
                values({db.Org},{grant},{id},{p.Subject},{db.User},now()+interval '1 hour'*{p.Hours},{p.AllowOriginal})
                """);
            await db.Audit("GRANT", grant, "Review", new { id, p });
            return Results.Json(new { grant }, statusCode: 201);
        });
        api.MapGet("/runs/{id:guid}/grants", (Guid id, LedgerDb db) =>
        {
            db.Allow("HSE_MANAGER");
            return db.Rows($"select id,expires_at,allow_original from audit_grants where run_id={id} and revoked_at is null and expires_at>now()");
        });
        api.MapPost("/grants/{id:guid}/revoke", async (Guid id, LedgerDb db) =>
        {
            db.Allow("HSE_MANAGER");
            Require(await db.Exec($"update audit_grants set revoked_at=now() where id={id} and revoked_at is null") == 1, "NOT_FOUND", 404);
            await db.Audit("REVOKE", id, "Access revoked", new { });
            return Results.Ok();
        });
        api.MapGet("/audit/events", async (LedgerDb db, long? before, string? action) =>
        {
            db.Allow("HSE_MANAGER");
            return await db.Rows($"""
                select seq,actor_id,action,target,reason,occurred_at,encode(event_hash,'hex') hash
                from audit_logs where seq<{before ?? long.MaxValue}
                and ({action ?? ""}='' or action={action ?? ""})
                order by seq desc limit 101
                """);
        });
        api.MapGet("/audit/verify", async (LedgerDb db) =>
        {
            var events = await db.Rows($"""
                select seq,actor_id,action,target,reason,detail->>'body' body,occurred_at,
                  encode(prev_hash,'hex') prev, encode(event_hash,'hex') hash from audit_logs order by seq
                """);
            string previous = Hex(new byte[32]);
            int count = 0;
            foreach (var row in events)
            {
                var body = row.Str("body");
                var payload = JsonNode.Parse(body)!;
                Require(++count == row["seq"]!.GetValue<int>() && payload["seq"]!.GetValue<int>() == count
                    && payload.Id("Org") == db.Org && payload.Id("User") == row.Id("actor_id")
                    && payload.Str("action") == row.Str("action") && payload.Str("target") == row.Str("target")
                    && payload.Str("reason") == row.Str("reason") && DateTimeOffset.Parse(payload.Str("stamp")) == DateTimeOffset.Parse(row.Str("occurred_at"))
                    && row.Str("prev") == previous && Hex(Hash(previous + body)) == row.Str("hash"), "AUDIT_MISMATCH");
                previous = row.Str("hash");
            }
            return new { count, head = previous };
        });
        app.MapGet("/review/{org:guid}/{id:guid}", async Task<IResult> (Guid org, Guid id, Guid? document, HttpContext ctx, LedgerDb db, Objects store) =>
        {
            Require(ctx.User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value == Auditor.ToString(), "FORBIDDEN", 403);
            await using var tx = await db.Database.BeginTransactionAsync();
            await db.Scope(org, true);
            db.User = Auditor;
            Require(!Identity.Business(org)||Identity.Strong(ctx),"MFA_REQUIRED",403);
            var grant = await db.One($"""
                select g.expires_at,g.allow_original,g.run_id,r.totals,encode(r.checksum,'hex') checksum
                from audit_grants g join calculation_runs r on r.id=g.run_id where g.id={id}
                and g.subject_id={Auditor} and g.revoked_at is null and g.expires_at>now()
                """);
            await db.Audit("AUDITOR_VIEW", id, "Read", new { document });
            var run = grant.Id("run_id");
            if (document is Guid doc)
            {
                Require(grant["allow_original"]!.GetValue<bool>(), "REDACTED", 403);
                var file = await db.One($"""
                    select d.*,encode(sha256,'hex') hash from evidence_documents d join activity_evidence a on a.document_id=d.id
                    join emission_entries e on e.activity_id=a.activity_id where e.run_id={run} and d.id={doc}
                    """);
                var data = await store.Read(file);
                await tx.CommitAsync();
                return Results.File(data, "application/octet-stream", file.Str("filename"));
            }
            var entries = await db.Rows($"""
                select e.component,e.tco2e,e.formula_text,a.document_id,a.locator,encode(d.sha256,'hex') hash
                from emission_entries e join activity_evidence a on e.activity_id=a.activity_id
                join evidence_documents d on a.document_id=d.id where e.run_id={run}
                """);
            await tx.CommitAsync();
            return Results.Ok(new { grant, entries });
        });
    }
}
