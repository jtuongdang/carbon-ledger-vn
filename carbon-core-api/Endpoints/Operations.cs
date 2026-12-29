public static class Operations
{
    record Goal(int Year,decimal Reduction,string Owner,string Measure);
    public static void Routes(RouteGroupBuilder api)
    {
        api.MapPost("/runs/{id:guid}/goals",async(Guid id,Goal input,LedgerDb db)=>{
            db.Allow("HSE_MANAGER");
            var baseline=await db.One($"""
                select extract(year from lower(p.span))::int y, (r.snapshot->'report'->>'total')::numeric total
                from calculation_runs r join reporting_periods p on p.id=r.period_id where r.id={id}
                """);
            Require(input.Year>baseline["y"]!.GetValue<int>()&&input.Year<=2100&&input.Reduction is >0 and <=100&&
                input.Owner?.Trim().Length is >0 and <=100&&input.Measure?.Trim().Length is >=5 and <=500,"INVALID_GOAL");
            var total=baseline["total"]!.GetValue<decimal>();
            var limit=decimal.Round(total*(100-input.Reduction)/100,12);
            await db.Audit("REDUCTION_PLAN",id,input.Measure!,new{input.Year,input.Reduction,input.Owner,limit});
            return Results.Json(new{limit},statusCode:201);
        });
        api.MapGet("/facilities/{facility:guid}/history",async(Guid facility,LedgerDb db)=>{
            await db.One($"select id from facilities where id={facility}");
            return await db.Rows($"""
              select r.id, extract(year from lower(p.span))::int as "year", p.profile->'expected' sources,
                r.snapshot->'report'->>'total' total,
                (select (detail->>'body')::jsonb from audit_logs where action='REDUCTION_PLAN' and target=r.id::text order by seq desc limit 1) plan
              from calculation_runs r join reporting_periods p on r.period_id=p.id where p.facility_id={facility}
              order by lower(p.span) desc
              """);
        });
        api.MapGet("/periods/{period:guid}/overview", async (Guid period,LedgerDb db)=>{
            var info=await db.One($"""
                select p.profile->'expected' expected,r.locked_at,
                  -- Decimal text of the sealed figures: a JSON number would become floating point in the browser.
                  (select jsonb_object_agg(key,value) from jsonb_each_text(r.totals)) totals,
                  r.snapshot->'report'->>'total' total,
                  (select count(*) from evidence_documents e where e.facility_id=p.facility_id) documents,
                  (select count(*) from report_exports x where x.run_id=r.id) exports
                from reporting_periods p left join calculation_runs r on r.period_id=p.id where p.id={period}
                """);
            var rows=await db.Rows($"""
                with current_rows as (
                  select distinct on(logical_id) id,category,slice_span,action,requires_approval
                  from activity_records where period_id={period} order by logical_id,revision desc)
                select category,count(*) records,
                  count(*) filter(where requires_approval and approved is null) waiting,
                  count(*) filter(where approved=false) rejected,
                  array_agg(distinct extract(month from lower(slice_span))::int) starts,
                  array_agg(distinct slice_span::text) spans
                from current_rows a left join approval_requests r on r.activity_id=a.id
                left join approval_decisions d on d.request_id=r.id
                where a.action='POST' group by category order by category
                """);
            return new{info,rows};
        });
    }
}
