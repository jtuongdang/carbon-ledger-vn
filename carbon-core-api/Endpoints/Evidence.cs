public static class Evidence
{
    public static void Routes(RouteGroupBuilder api)
    {
        api.MapGet("/facilities", (LedgerDb db) => db.Rows($"""
            select f.id,f.name,f.code,p.profile,p.id period,lower(p.span) start,upper(p.span) end_exclusive,
                p.revision,r.id run from facilities f join reporting_periods p on f.id=p.facility_id
                left join calculation_runs r on r.period_id=p.id order by f.code,start,p.revision
            """));
        api.MapPost("/facilities/{id:guid}/periods", async (Guid id, PeriodBody body, LedgerDb db) =>
        {
            db.Allow("HSE_MANAGER");
            Require(!Identity.Business(db.Org),"PROFILE_REQUIRED");
            Require(body.Year is > 1990 and < 2100, "INVALID_YEAR");
            await db.One($"select id from facilities where id={id}");
            var period = Guid.NewGuid();
            var profile = Json(new { mode = "TEST_ONLY", edition = "TEST-v1", gwp = "AR5", expected = new[] { "GRID", "DO" } });
            await db.Exec($"""
                insert into reporting_periods(org_id,id,facility_id,span,profile) values
                ({db.Org},{period},{id},daterange(make_date({body.Year},1,1),make_date({body.Year + 1},1,1)),{profile}::jsonb)
                """);
            await db.Audit("CREATE_PERIOD", period, "New year", body);
            return Results.Json(new { period }, statusCode: 201);
        });
        api.MapPost("/invoices/{invoice:guid}/documents/{document:guid}", async (Guid invoice, Guid document, Link input, LedgerDb db) =>
        {
            db.Allow("EDITOR", "HSE_MANAGER");
            Require(!string.IsNullOrWhiteSpace(input.Reason), "REASON_REQUIRED");
            await db.One($"""
                select i.id from invoices i join proposals p on p.document_id={document}
                join evidence_documents d on d.id=p.document_id
                join activity_records a on a.invoice_id=i.id
                join reporting_periods r on a.period_id=r.id and r.facility_id=d.facility_id
                where i.id={invoice} and upper(p.fields->>'number')=i.invoice_no and upper(p.fields->>'seller')=i.seller_tax_code
                  and upper(p.fields->>'serial')=i.invoice_serial
                """);
            await db.Exec($"insert into invoice_documents values({db.Org},{invoice},{document}) on conflict do nothing");
            await db.Audit("LINK", invoice, input.Reason, new { document });
            return Results.Ok();
        });
        api.MapGet("/documents", (Guid facility, Guid? period, LedgerDb db) => db.Rows($"""
            select d.id,d.filename,d.created_at,j.status,j.result->>'error' error,j.id job,
                exists(select from audit_logs log where log.action='EXCLUDE_FAILED' and log.target=j.id::text
                  and (log.detail->>'body')::jsonb->'detail'->>'period'={period ?? Guid.Empty}::text) excluded
            from evidence_documents d join jobs j on d.id=j.document_id
            where d.facility_id={facility} order by d.created_at desc
            """));
        api.MapGet("/documents/{id:guid}", async (Guid id, Objects store, LedgerDb db) =>
        {
            var file = await db.One($"select *,encode(sha256,'hex') hash from evidence_documents where id={id}");
            await db.Audit("DOWNLOAD", id, "Evidence", new { });
            return Results.File(await store.Read(file), "application/octet-stream", file.Str("filename"));
        });
        api.MapPost("/documents", Upload);
    }
    static async Task<IResult> Upload(Guid facility, HttpRequest request, LedgerDb db, Objects store)
    {
        db.Allow("EDITOR", "HSE_MANAGER");
        await db.One($"select id from facilities where id={facility}");
        var form = await request.ReadFormAsync();
        var file = form.Files.GetFile("file") ?? throw new Failure(400, "FILE_REQUIRED");
        Require(file.Length is > 0 and <= 10485760, "FILE_SIZE", 413);
        var name = Path.GetFileName(file.FileName);
        using var data = new MemoryStream();
        await file.CopyToAsync(data);
        return await Ingest(facility,name,data.ToArray(),db,store);
    }
    internal static async Task<IResult> Ingest(Guid facility,string name,byte[] bytes,LedgerDb db,Objects store)
    {
        Require(bytes.Length is >0 and <=10485760,"FILE_SIZE",413);
        var media = Path.GetExtension(name).ToLowerInvariant() switch
        {
            ".pdf" when bytes.AsSpan().StartsWith("%PDF-"u8) => "application/pdf",
            ".xml" when Encoding.UTF8.GetString(bytes).TrimStart(' ', '\t', '\n', '\r', '\uFEFF').StartsWith('<') => "application/xml",
            ".xlsx" when bytes.AsSpan().StartsWith("PK"u8) => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            ".png" when bytes.AsSpan().StartsWith(new byte[] { 137, 80, 78, 71 }) => "image/png",
            ".jpg" or ".jpeg" when bytes.AsSpan().StartsWith(new byte[] { 255, 216 }) => "image/jpeg",
            _ => throw new Failure(422, "UNSUPPORTED_FILE")
        };
        var hash = SHA256.HashData(bytes);
        var existing = await db.Rows($"select id from evidence_documents where sha256={hash}");
        if (existing.Count > 0) return Results.Conflict(new { code = "DUPLICATE_FILE", id = existing[0].Id() });
        var id = Guid.NewGuid();
        var key = $"{db.Org}/original/{id}";
        var version = await store.Put(key, bytes);
        await db.Exec($"""
            insert into evidence_documents(org_id,id,sha256,object_key,version_id,media_type,byte_count,created_by,filename,facility_id)
            values({db.Org},{id},{hash},{key},{version},{media},{bytes.Length},{db.User},{name},{facility})
            """);
        var job = Guid.NewGuid();
        await db.Enqueue(job, "EXTRACT", id, null, new { media });
        await db.Audit("UPLOAD", id, "Evidence", new { hash = Hex(hash), version });
        return Results.Json(new { id, job }, statusCode: 202);
    }
    record Link(string Reason);
    record PeriodBody(int Year);
}
