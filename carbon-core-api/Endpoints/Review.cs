public static class Review
{
    public static void Routes(RouteGroupBuilder api)
    {
        api.MapGet("/proposals", (Guid facility, LedgerDb db) => db.Rows($"""
            select p.*,d.filename,a.id activity,a.revision,a.inputs,a.requires_approval,a.author_id,
               r.id approval,r.reason,dec.approved,dec.reason decision_reason,
               exists(select from invoice_documents k join invoices i on i.id=k.invoice_id
                 join activity_records z on z.invoice_id=i.id
                 where k.document_id=p.document_id and i.invoice_no=upper(p.fields->>'number')
                 and i.seller_tax_code=upper(p.fields->>'seller') and i.invoice_serial=upper(p.fields->>'serial')
                 and z.invoice_line=case when p.fields->'locator'->>'type'='XLSX' then '1' else p.line_key end
                 and z.proposal_id<>p.id) linked,
               exists(select from activity_records ar join calculation_runs cr on cr.period_id=ar.period_id
                 where ar.proposal_id=p.id) frozen
            from proposals p join evidence_documents d on d.id=p.document_id
            left join lateral(select * from activity_records where proposal_id=p.id order by revision desc,created_at limit 1) a on true
            left join approval_requests r on r.activity_id=a.id
            left join approval_decisions dec on dec.request_id=r.id
            where d.facility_id={facility} order by p.created_at desc,p.line_key
            """));
        api.MapGet("/proposals/{id:guid}/history", (Guid id, LedgerDb db) => db.Rows($"""
            select a.revision,a.quantity,a.unit,a.quality,a.inputs->>'Edition' edition,a.inputs->>'Reason' reason,
                   lower(a.slice_span) start,upper(a.slice_span) finish,a.requires_approval,v.approved,v.reason decision,a.created_at
            from activity_records a left join approval_requests r on r.activity_id=a.id
            left join approval_decisions v on v.request_id=r.id where a.proposal_id={id}
            order by a.revision desc,lower(a.slice_span)
            """));
        api.MapPost("/proposals/{id:guid}/verify", Verify);
        api.MapPost("/approvals/{id:guid}", async (Guid id, Decision input, LedgerDb db) =>
        {
            db.Allow("HSE_MANAGER", "AUDITOR");
            Require(!string.IsNullOrWhiteSpace(input.Reason), "REASON_REQUIRED");
            var request = await db.One($"""
                select r.* from approval_requests r join activity_records a on r.activity_id=a.id
                where r.id={id} and not exists(select from activity_records b where b.proposal_id=a.proposal_id and b.revision>a.revision)
                """);
            Require(request.Id("requested_by") != db.User, "SELF_APPROVAL", 403);
            await db.Exec($"""
                insert into approval_decisions(org_id,period_id,request_id,requested_by,reviewer_id,reviewer_role,approved,reason)
                select {db.Org},r.period_id,r.id,r.requested_by,{db.User},{db.Role},{input.Approved},{input.Reason}
                from approval_requests r join activity_records a on r.activity_id=a.id
                where (a.proposal_id,a.revision)=(select x.proposal_id,x.revision from activity_records x where x.id={request.Id("activity_id")})
                """);
            await db.Audit("DECISION", id, input.Reason, input);
            return Results.Ok();
        });
    }
    record Decision(bool Approved, string Reason);
    record Input(string Number, string Serial, string Seller, string Quantity, string Unit, string Category,
        DateOnly Start, DateOnly End, string Reason, int Revision = 0, string Edition = "TEST-v1", decimal? Uncertainty = null, string Quality = "INVOICED", decimal? Density=null, decimal? Ncv=null, string? Basis=null);
    static async Task<IResult> Verify(Guid id, Input input, LedgerDb db)
    {
        db.Allow("EDITOR", "HSE_MANAGER");
        var proposal = await db.One($"""
            select p.*,d.facility_id from proposals p join evidence_documents d on p.document_id=d.id where p.id={id}
            """);
        var fields = proposal["fields"]!;
        var facility = proposal.Id("facility_id");
        var raw = Quantity.Parse(input.Quantity);
        var (quantity, unit) = Quantity.Normalize(input.Category, raw, input.Unit);
        Require(quantity > 0 && quantity < 1000000000000000m && input.Start < input.End &&
            input.End.DayNumber - input.Start.DayNumber <= 366 && input.Uncertainty is not < 0, "INVALID_INPUT");
        bool business=Identity.Business(db.Org);
        if(business){
            db.Allow("EDITOR");
            Require(input.Edition is Vietnam.Edition or Vietnam.Legacy,"TEST_FACTORS_FORBIDDEN");
            Vietnam.ValidateConversion(input.Category,unit,input.Density,input.Ncv,input.Basis);
        } else Require((input.Category is "GRID" or "DO" or "FREIGHT" or "R32" or "R134A" or "R410A") && (input.Category!="DO"||unit=="L"),"UNIT_MISMATCH");
        var seller = (input.Seller ?? "").Trim().ToUpperInvariant();
        var serial = (input.Serial ?? "").Trim().ToUpperInvariant();
        var number = (input.Number ?? "").Trim().ToUpperInvariant();
        Require(seller.Length > 0 && serial.Length > 0 && number.Length > 0, "INVOICE_KEY");
        var previous = await db.Rows($"""
            select * from activity_records where proposal_id={id} order by revision desc limit 1
            """);
        var old = previous.FirstOrDefault();
        Require((old?["revision"]?.GetValue<int>() ?? 0) == input.Revision, "STALE_INPUT", 412);
        var existing = await db.Rows($"""
            select id from invoices where seller_tax_code={seller} and invoice_serial={serial} and invoice_no={number}
            """);
        Guid invoice = existing.FirstOrDefault()?.Id() ?? Guid.NewGuid();
        if (old != null) Require(old.Id("invoice_id") == invoice && old.Str("service_span") == $"[{input.Start:yyyy-MM-dd},{input.End:yyyy-MM-dd})", "IDENTITY_CHANGED");
        if (existing.Count == 0)
        {
            var issued = DateOnly.TryParse(fields.Str("day"), out var day) ? day : input.Start;
            await db.Exec($"""
                insert into invoices(org_id,id,seller_tax_code,invoice_serial,invoice_no,issued_on,kind)
                values({db.Org},{invoice},{seller},{serial},{number},{issued},'ORIGINAL')
                """);
        }
        var line = fields["locator"]!.Str("type") == "XLSX" ? "1" : proposal.Str("line_key");
        var conflict = await db.Rows($"select id from activity_records where invoice_id={invoice} and invoice_line={line} and proposal_id<>{id}");
        if (conflict.Count > 0) return Results.Conflict(new { code = "DUPLICATE_INVOICE", invoice });
        var document = proposal.Id("document_id");
        await db.Exec($"insert into invoice_documents values({db.Org},{invoice},{document}) on conflict do nothing");
        var periods = await db.Rows($"""
            select p.id,p.profile,lower(span) a,upper(span) b,r.id locked from reporting_periods p
            left join calculation_runs r on r.period_id=p.id
            where facility_id={facility} and span && daterange({input.Start},{input.End})
            order by lower(span) for update of p
            """);
        Require(periods.All(p => p["locked"] == null), "PERIOD_LOCKED", 423);
        Require(input.Quality is "INVOICED" or "MEASURED" or "ESTIMATED", "INVALID_QUALITY");
        bool approval = input.Quality == "ESTIMATED" || input.Category != fields.Str("category") || input.Edition != "TEST-v1"
            || (old != null && old["inputs"]!.Str("Edition") != input.Edition);
        if (!approval)
        {
            try
            {
                var (baseline, _) = Quantity.Normalize(input.Category, Quantity.Parse(fields.Str("quantity")), fields.Str("unit"));
                approval = Math.Abs(quantity - baseline) > baseline * 0.10m;
            }
            catch (Failure) { approval = true; }
        }
        Require(business || input.Edition is "TEST-v1" or "TEST-v2", "FACTOR_MISSING");
        if (input.Uncertainty is > 10000) throw new Failure(422, "INVALID_UNCERTAINTY");
        if (input.Revision > 0 || approval || input.Quantity != fields.Str("quantity") || number != fields.Str("number").ToUpperInvariant() ||
            seller != fields.Str("seller").ToUpperInvariant() || serial != fields.Str("serial").ToUpperInvariant())
            Require(!string.IsNullOrWhiteSpace(input.Reason), "REASON_REQUIRED");
        var logical = old?.Id("logical_id") ?? Guid.NewGuid();
        var cursor = input.Start;
        var result = new List<Guid>();
        foreach (var p in periods)
        {
            if(business) {
                Require(input.Edition==p["profile"]!.Str("edition"),"EDITION_MISMATCH");
            }
            if(business) Require(p["profile"]!["expected"]!.Deserialize<string[]>()!.Contains(input.Category),"SOURCE_PROFILE_MISMATCH");
            var period = p.Id();
            var start = DateOnly.Parse(p.Str("a"));
            var end = DateOnly.Parse(p.Str("b"));
            Require(start <= cursor, "PERIOD_GAP");
            var until = end < input.End ? end : input.End;
            var portion = Quantity.Portion(quantity, input.Start, input.End, cursor, until);
            var activity = Guid.NewGuid();
            var hash = Hash(Json(new { input, id, document, period, portion, logical, fields }));
            await db.Exec($"""
                insert into activity_records(org_id,id,period_id,logical_id,revision,action,proposal_id,invoice_id,invoice_line,
                source_key,category,service_span,slice_span,raw_qty,raw_unit,quantity,unit,inputs,quality,uncertainty_pct,requires_approval,author_id,content_hash)
                values({db.Org},{activity},{period},{logical},{input.Revision + 1},'POST',{id},{invoice},{line},{seller},{input.Category},
                daterange({input.Start},{input.End}),daterange({cursor},{until}),{raw},{input.Unit},{portion},{unit},{Json(input)}::jsonb,
                {input.Quality},{input.Uncertainty},{approval},{db.User},{hash})
                """);
            await db.Exec($"insert into activity_evidence values({db.Org},{period},{activity},{document},'quantity',{Json(fields["locator"])}::jsonb)");
            if (approval) await db.Exec($"""
                insert into approval_requests(org_id,period_id,activity_id,requested_by,reason,diff,basis_hash)
                values({db.Org},{period},{activity},{db.User},{input.Reason},{Json(new { fields, input })}::jsonb,{hash})
                """);
            result.Add(activity);
            cursor = until;
        }
        Require(cursor == input.End, "PERIOD_GAP");
        await db.Audit("VERIFY", id, string.IsNullOrWhiteSpace(input.Reason) ? "Confirmed" : input.Reason, new { result, approval, input });
        return Results.Json(new { approval, result }, statusCode: 201);
    }
}
