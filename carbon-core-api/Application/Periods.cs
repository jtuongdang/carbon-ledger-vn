public record RunRequest(Product[]? products = null, string? reason = null);

public static class Periods
{
    // Preserve ordinal object keys and array order for existing frozen runs.
    static void Canonical(Utf8JsonWriter writer, JsonElement value)
    {
        switch (value.ValueKind)
        {
            case JsonValueKind.Object:
                writer.WriteStartObject();
                foreach (var property in value.EnumerateObject().OrderBy(p => p.Name, StringComparer.Ordinal))
                {
                    writer.WritePropertyName(property.Name);
                    Canonical(writer, property.Value);
                }
                writer.WriteEndObject();
                break;
            case JsonValueKind.Array:
                writer.WriteStartArray();
                foreach (var item in value.EnumerateArray()) Canonical(writer, item);
                writer.WriteEndArray();
                break;
            default:
                value.WriteTo(writer);
                break;
        }
    }
    public static byte[] Digest(object data)
    {
        var output = new System.Buffers.ArrayBufferWriter<byte>();
        using var document = JsonSerializer.SerializeToDocument(data);
        using (var writer = new Utf8JsonWriter(output)) Canonical(writer, document.RootElement);
        return SHA256.HashData(output.WrittenSpan);
    }
    static async Task<Inventory> Load(LedgerDb db, Guid period, Product[] products)
    {
        var p = await db.One($"""
            select f.name,f.sector,p.profile,lower(p.span) start,upper(p.span) finish,c.name organization
            from reporting_periods p join facilities f on f.id=p.facility_id
            cross join clients_for({db.User}) c where c.id={db.Org} and p.id={period}
            """);
        var rows = await db.Rows($"""
            with latest as (select distinct on(logical_id) * from activity_records where period_id={period}
               order by logical_id,revision desc)
            select a.id,e.document_id,d.filename,encode(d.sha256,'hex') hash,e.locator,i.invoice_no as number,
                i.invoice_serial serial,i.seller_tax_code seller,a.category,a.unit,a.quantity,lower(slice_span) start,
                upper(slice_span) as "end",a.inputs->>'Edition' edition,a.quality,a.uncertainty_pct uncertainty,
                a.revision,a.author_id,a.requires_approval,v.approved,r.reason,v.reason decision,v.reviewer_id,a.inputs,
                encode(a.content_hash,'hex') content_hash
            from latest a join activity_evidence e on e.activity_id=a.id and e.field_key='quantity'
            join evidence_documents d on e.document_id=d.id join invoices i on i.id=a.invoice_id
            left join approval_requests r on r.activity_id=a.id left join approval_decisions v on v.request_id=r.id
            where a.action='POST' order by a.id
            """);
        var business=Vietnam.Live(p["profile"]!.AsObject());
        var gridYear=p["profile"]!["gridYear"]?.GetValue<int>()??0;
        var factors = await db.Rows($"""
            select *,encode(source_hash,'hex') hash from emission_factors
            where (region='VN' or region={"VN-"+period}) and published_on<=current_date and
              (case when {business} and source_code='GRID' then extract(year from valid_from)={gridYear}
               else valid_from<{DateOnly.Parse(p.Str("finish"))} and valid_to>{DateOnly.Parse(p.Str("start"))} end)
              and (case when {business} then edition={p["profile"]!.Str("edition")} else edition like 'TEST-%' end) order by id
            """);
        // Reading the source dates here prevents an unreviewed upload from silently dropping out of the close.
        var pending = await db.One($"""
            select count(*) pending from evidence_documents d
            join reporting_periods rp on rp.id={period} and rp.facility_id=d.facility_id
            join jobs j on j.document_id=d.id
            left join proposals pr on pr.document_id=d.id
            where j.status in ('READY','LEASED') or (j.status='DEAD' and not exists(
                select from audit_logs log where log.action='EXCLUDE_FAILED' and log.target=j.id::text
                and log.detail->>'body' is not null and (log.detail->>'body')::jsonb->'detail'->>'period'=rp.id::text))
              or (
              pr.id is not null and
              (coalesce(pr.fields->>'day','')='' or left(pr.fields->>'day',4)=to_char(lower(rp.span),'YYYY'))
              and not exists(select from activity_records a where a.proposal_id=pr.id)
              and not exists(select from invoice_documents l join invoices i on l.invoice_id=i.id
                  where l.document_id=d.id and i.invoice_no=upper(pr.fields->>'number')
                  and i.seller_tax_code=upper(pr.fields->>'seller') and i.invoice_serial=upper(pr.fields->>'serial')
                  and exists(select from activity_records z where z.invoice_id=i.id and z.invoice_line=case when pr.fields->'locator'->>'type'='XLSX' then '1' else pr.line_key end and z.proposal_id<>pr.id)))
            """);
        p["profile"]!["pending"] = pending["pending"]!.GetValue<int>();
        return new(period, p.Str("name"), p.Str("organization"), p.Str("sector"), DateOnly.Parse(p.Str("start")),
            DateOnly.Parse(p.Str("finish")), p["profile"]!.AsObject(), rows.Select(r => r.Deserialize<Activity>()!).ToList(),
            factors.Select(r => r.Deserialize<Factor>()!).ToList(), products);
    }

    // Presentation values stay outside the sealed snapshot, including for older runs.
    static object Display(Report report)
    {
        static string Amount(decimal value) => value.ToString(System.Globalization.CultureInfo.InvariantCulture);
        return new {
            total = Amount(report.total),
            scopes = report.entries.GroupBy(e=>e.scope).ToDictionary(g=>g.Key,g=>Amount(g.Sum(e=>e.tco2e))),
            activities = report.entries.GroupBy(e=>e.activity).ToDictionary(g=>g.Key,g=>Amount(g.Sum(e=>e.tco2e))),
            byLine = report.entries.GroupBy(e=>e.line).ToDictionary(g=>g.Key,
                g=>g.GroupBy(e=>e.activity).ToDictionary(a=>a.Key,a=>Amount(a.Sum(e=>e.tco2e)))),
            lines = report.totals.ToDictionary(x=>x.Key,x=>Amount(x.Value))
        };
    }
    public static void Routes(RouteGroupBuilder api)
    {
        api.MapGet("/periods/{period:guid}/activities", async (Guid period, int? offset, int? limit, LedgerDb db) =>
        {
            Require(offset is not < 0 && limit is not < 1 and not > 200, "PAGE_SIZE");
            await db.One($"select id from reporting_periods where id={period}");
            return await db.Rows($"""
                select a.id,a.category,a.quantity,a.unit,a.revision,a.quality,a.requires_approval,
                    i.invoice_no number,lower(a.slice_span) start,upper(a.slice_span) finish,d.approved
                from activity_records a join invoices i on i.id=a.invoice_id
                left join approval_requests r on r.activity_id=a.id left join approval_decisions d on d.request_id=r.id
                where a.period_id={period} and a.action='POST' and not exists
                  (select from activity_records b where b.period_id={period} and b.logical_id=a.logical_id and b.revision>a.revision)
                order by a.id limit {limit ?? 100} offset {offset ?? 0}
                """);
        });
        api.MapPost("/periods/{period:guid}/preflight", async (Guid period, RunRequest body, LedgerDb db) =>
        {
            var frozen = await db.Rows($"select id,locked_at,locked_by,snapshot,encode(checksum,'hex') checksum from calculation_runs where period_id={period}");
            if (frozen.Count > 0)
            {
                var saved = frozen[0];
                return Results.Ok(new { run = saved.Id(), snapshot = saved["snapshot"], checksum = saved.Str("checksum"),
                    locked_at = saved.Str("locked_at"), locked_by = saved.Id("locked_by"),
                    display = Display(saved["snapshot"]!["report"]!.Deserialize<Report>()!) });
            }
            var input = await Load(db, period, body.products ?? []);
            var report = Engine.Calculate(input);
            return Results.Ok(new { snapshot = new { input, report }, display = Display(report), input_hash = Hex(Digest(input)) });
        });
        api.MapPost("/periods/{period:guid}/lock", async (Guid period, RunRequest body, LedgerDb db, HttpRequest req, Objects store) =>
        {
            db.Allow("HSE_MANAGER");
            await db.One($"select id from reporting_periods where id={period} for update");
            Require((await db.Rows($"select id from calculation_runs where period_id={period}")).Count == 0, "PERIOD_LOCKED", 423);
            var input = await Load(db, period, body.products ?? []);
            var inputHash = Digest(input);
            Require(req.Headers.IfMatch.ToString().Trim('"') == Hex(inputHash), "STALE_INPUT", 412);
            var report = Engine.Calculate(input);
            Require(report.blockers.Count == 0, "PREFLIGHT_FAILED");
            Require(!string.IsNullOrWhiteSpace(body.reason), "REASON_REQUIRED");
            var documents = await db.Rows($"""
                select distinct d.id,d.object_key,d.version_id,encode(d.sha256,'hex') hash from evidence_documents d
                join activity_evidence a on a.document_id=d.id where a.period_id={period}
                """);
            foreach (var file in documents) await store.Read(file);
            var engine=Vietnam.EngineId(input);
            var snapshot = new { input, report, engine };
            var checksum = Digest(snapshot);
            var run = Guid.NewGuid();
            // FK probes into newly inserted rows have no current statistics until commit.
            // Keep indexed lookups for this transaction, including deferred checks.
            await db.Exec($"SET LOCAL enable_seqscan = off");
            await SaveEntries(db, run, period, report, engine);
            await db.Exec($"""
                insert into calculation_runs(org_id,id,period_id,engine_version,engine_digest,input_hash,snapshot,totals,checksum,locked_by)
                values({db.Org},{run},{period},{engine},{Hash(engine)},{inputHash},{Json(snapshot)}::jsonb,
                {Json(report.totals)}::jsonb,{checksum},{db.User})
                """);
            await db.Audit("LOCK", run, body.reason!, new { period, checksum = Hex(checksum), report.warnings });
            return Results.Json(new { run, checksum = Hex(checksum) }, statusCode: 201);
        });
        api.MapGet("/runs/{id:guid}/replay", async (Guid id, LedgerDb db) =>
        {
            var run = await db.One($"select snapshot,encode(checksum,'hex') checksum from calculation_runs where id={id}");
            var input = run["snapshot"]!["input"]!.Deserialize<Inventory>()!;
            var report = Engine.Calculate(input);
            var checksum = Hex(Digest(new { input, report, engine = Vietnam.EngineId(input) }));
            return new { checksum, match = checksum == run.Str("checksum") };
        });
        api.MapGet("/documents/{id:guid}/usage", (Guid id, LedgerDb db) => db.Rows($"""
            select a.activity_id,e.run_id,e.id entry,l.line_key,a.locator from activity_evidence a
            join emission_entries e on e.activity_id=a.activity_id join line_entries l on l.entry_id=e.id and l.run_id=e.run_id
            where a.document_id={id}
            """));
    }

    static async Task SaveEntries(LedgerDb db, Guid run, Guid period, Report report,string engine)
    {
        foreach (var factor in report.entries.Select(e => e.factor).Distinct())
            await db.Exec($"insert into factor_snapshots values({db.Org},{period},{run},{factor.id},{factor.id},{Json(factor)}::jsonb,{Digest(factor)})");
        foreach (var (line, value) in report.totals)
            await db.Exec($"insert into report_lines values({db.Org},{period},{run},{line},'emissions','tCO2e',{value},{engine})");
        foreach (var chunk in report.entries.Chunk(500))
        {
            var payload = Json(chunk.Select(e => new { entry = e, digest = Hex(Digest(e)) }));
            await db.Exec($"""
                with data as (select x->'entry' e,x->>'digest' digest from jsonb_array_elements({payload}::jsonb) x),
                inserted as (
                insert into emission_entries(org_id,period_id,run_id,activity_id,factor_snapshot_id,segment,scope,basis,gas,component,
                  formula_id,formula_text,operands,gas_kg,tco2e,uncertainty_pct,checksum)
                select {db.Org},{period},{run},(e->>'activity')::uuid,(e->'factor'->>'id')::uuid,
                  daterange((e->>'start')::date,(e->>'end')::date),(e->>'scope')::smallint,
                  e->'factor'->>'method',e->'factor'->>'gas',e->>'line',{engine},e->>'formula',e,
                  (e->>'gas_kg')::numeric,(e->>'tco2e')::numeric,(e->>'uncertainty')::numeric,decode(digest,'hex')
                from data returning org_id,period_id,run_id,component,id,tco2e)
                insert into line_entries select * from inserted
                """);
        }
        // Allocate the same direct emissions represented in the frozen exchange sheet.
        // Cumulative rounding reconciles both each entry and each product total.
        var direct = report.entries.Where(x => x.scope == 1).ToList();
        var allocated = new decimal[direct.Count];
        foreach (var allocation in report.allocations)
        {
            var product = allocation.product;
            var output = Guid.NewGuid();
            await db.Exec($"""
                insert into production_outputs(org_id,period_id,run_id,id,product_code,hs_code,cn_code,
                  production_line_id,process_code,output_t,route_inputs)
                values({db.Org},{period},{run},{output},{product.code},{product.cn[..6]},{product.cn},
                   {Guid.NewGuid()},{product.route},{product.output},{Json(product)}::jsonb)
                """);
            decimal running = 0, previous = 0;
            var portions = new List<object>();
            for (int i = 0; i < direct.Count; i++)
            {
                var entry = direct[i];
                running += entry.tco2e;
                decimal target = decimal.Round(running * product.ratio, 12, MidpointRounding.ToEven);
                decimal amount = allocation == report.allocations[^1] ? entry.tco2e - allocated[i] : target - previous;
                previous = target;
                allocated[i] += amount;
                Require(amount >= 0, "ALLOCATION_PRECISION");
                portions.Add(new { entry.activity, entry.line, entry.start, amount });
            }
            await db.Exec($"""
                insert into allocations
                select {db.Org},{period},{run},e.id,{output},{product.ratio},'DECLARED',(item->>'amount')::numeric
                from jsonb_array_elements({Json(portions)}::jsonb) item join emission_entries e
                  on e.activity_id=(item->>'activity')::uuid and e.component=item->>'line'
                  and lower(e.segment)=(item->>'start')::date where e.run_id={run}
                """);
        }
    }
}
