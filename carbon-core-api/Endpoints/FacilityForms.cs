using System.Globalization;
using System.Text.RegularExpressions;

public static class FacilityForms
{
    public record Draft(int Revision, Dictionary<string, string>? Fields);
    public record Field(string Key, string Label, string Group, bool Numeric = false);
    public record Withdrawal(int Revision, string Reason);

    static IEnumerable<Field> Fields(string code)
    {
        const string identity = "Thông tin cơ sở";
        yield return new("address", "Địa chỉ", identity);
        yield return new("registration", "Giấy phép kinh doanh · số, ngày và nơi cấp", identity);
        yield return new("representative", "Người đại diện theo pháp luật", identity);
        yield return new("industry", "Lĩnh vực hoạt động", identity);
        yield return new("boundary", "Ranh giới và phạm vi hoạt động", identity);
        if (code == "PLAN")
        {
            const string scenario = "Kịch bản và biện pháp";
            yield return new("inventory", "Diễn giải kết quả kiểm kê gần nhất", scenario);
            yield return new("scenario", "Phương pháp và đầu vào của kịch bản chưa giảm nhẹ", scenario);
            yield return new("measures", "Biện pháp, hoạt động và mục tiêu", scenario);
            yield return new("owner", "Đơn vị hoặc người phụ trách", scenario);
            for (int year = 2026; year <= 2030; year++)
            {
                const string targets = "Mục tiêu 2026–2030";
                yield return new("base" + year, year + " · Dự kiến phát thải (tCO₂e)", targets, true);
                yield return new("cut" + year, year + " · Mục tiêu giảm (tCO₂e)", targets, true);
            }
            const string execution = "Thực hiện và giám sát";
            yield return new("execution", "Cách thực hiện, tiến độ và nguồn lực", execution);
            yield return new("measurement", "Phương pháp đo đạc mức giảm", execution);
            yield return new("monitoring", "Giám sát và đánh giá", execution);
            yield return new("reporting", "Chế độ báo cáo, kỳ hạn và nơi nhận", execution);
            yield break;
        }
        const string activity = "Hoạt động và dữ liệu";
        yield return new("infrastructure", "Hạ tầng, công nghệ và hoạt động", activity);
        yield return new("sinks", "Bể hấp thụ trong phạm vi (ghi rõ nếu không có)", activity);
        yield return new("collection", "Phương pháp thu thập số liệu theo từng nguồn", activity);
        if (code == "RESULT")
        {
            const string results = "Kết quả giảm nhẹ";
            yield return new("activity", "Kết quả thu thập số liệu hoạt động", activity);
            yield return new("scenario", "Căn cứ kịch bản chưa áp dụng biện pháp", activity);
            yield return new("baseline", "Phát thải dự kiến khi chưa giảm nhẹ (tCO₂e)", results, true);
            yield return new("measures", "Công nghệ và biện pháp đã áp dụng", results);
            yield return new("method", "Phương pháp tính mức giảm", results);
            yield return new("achieved", "Lượng giảm thực hiện (tCO₂e)", results, true);
            yield return new("evidence", "Căn cứ kết quả theo từng biện pháp", results);
            yield return new("assessment", "Độ tin cậy và độ không chắc chắn", results);
            yield break;
        }
        yield return new("dataSystem", "Hệ thống đo đạc và dữ liệu", activity);
        yield return new("limits", "Hạn chế và nguyên nhân thực tế", activity);
        const string review = "Phương pháp và đánh giá";
        yield return new("method", "Phương pháp theo nguồn, căn cứ hệ số và GWP", review);
        yield return new("reconcile", "Đối chiếu nguồn mở rộng và phạm vi 3, xử lý trùng lặp", review);
        yield return new("quality", "Kiểm soát chất lượng và tính đầy đủ", review);
        yield return new("assessment", "Độ tin cậy, độ không chắc chắn của dữ liệu và kết quả", review);
        yield return new("changes", "Thay đổi phạm vi, phương pháp, hệ số và tính lại kỳ trước", review);
    }

    static async Task<JsonNode> Context(LedgerDb db, Guid run)
    {
        return await db.One($"""
            select r.id, r.period_id, encode(r.checksum,'hex') checksum,
              r.snapshot->'input'->'profile' profile, r.snapshot->'report'->>'total' total,
              r.snapshot->'report'->'warnings' warnings, extract(year from lower(p.span))::int as "year",
              (select (detail->>'body')::jsonb from audit_logs where target=r.id::text
               and action='REDUCTION_PLAN' order by seq desc limit 1) goal,
              (select json_build_object('revision',revision,'state',state,'direct',snapshot->'report'->>'direct')
               from extension_versions where period_id=p.id order by revision desc limit 1) supplement,
              (select json_build_object('run',old.id,'profile',old.snapshot->'input'->'profile',
                'checksum',encode(old.checksum,'hex'),'total',old.snapshot->'report'->>'total')
               from reporting_periods q join calculation_runs old on old.period_id=q.id
               where q.facility_id=p.facility_id and upper(q.span)=lower(p.span)
                and lower(q.span)=(lower(p.span)-interval '1 year')::date
               order by q.revision desc limit 1) prior
            from calculation_runs r join reporting_periods p on p.id=r.period_id
            where r.id={run} and extract(doy from lower(p.span))=1
              and upper(p.span)=(lower(p.span)+interval '1 year')::date
            """);
    }

    static Task<List<JsonNode>> History(LedgerDb db, Guid run, string code) => db.Rows($"""
        select seq,action,occurred_at,reason, (detail->>'body')::jsonb->'detail' as data
        from audit_logs where target={run.ToString()} and action in ('FORM_SAVE','FORM_ISSUE','FORM_WITHDRAW')
        and (detail->>'body')::jsonb->'detail'->>'code'={code} order by seq desc
        """);

    static void Authorize(LedgerDb db, string code)
    {
        db.Allow("HSE_MANAGER");
        Require(code is "YEAR" or "PAIR" or "RESULT" or "PLAN", "INVALID_FORM");
    }

    static int Revision(JsonNode? entry) => entry?["data"]?["revision"]?.GetValue<int>() ?? 0;
    static List<Field> Schema(string code, int year)
    {
        var fields = Fields(code).ToList();
        if (code != "PAIR") return fields;
        return new[] { year - 1, year }.SelectMany(y => fields.Select(f => f with
        {
            Key = (y == year ? "" : "prior_") + f.Key, Group = y + " · " + f.Group
        })).ToList();
    }

    static Dictionary<string, string> Normalize(List<Field> schema, Dictionary<string, string> values)
    {
        Require(values.Keys.All(k => schema.Any(f => f.Key == k)), "INVALID_FIELD");
        var fields = new Dictionary<string, string>();
        foreach (var f in schema)
        {
            var value = values.GetValueOrDefault(f.Key)?.Trim() ?? "";
            Require(value.Length <= 1500 && !value.Any(c => char.IsControl(c) && c != '\n'), "INVALID_FIELD");
            if (f.Numeric && value.Length > 0)
            {
                value = value.Replace(',', '.');
                Require(Regex.IsMatch(value, @"^[0-9]{1,15}(\.[0-9]{1,12})?$"), "INVALID_AMOUNT");
            }
            fields[f.Key] = value;
        }
        for (int year = 2026; year <= 2030; year++)
        {
            if (fields.GetValueOrDefault("base" + year) is { Length: > 0 } baseline &&
                fields.GetValueOrDefault("cut" + year) is { Length: > 0 } cut)
                Require(decimal.Parse(cut, CultureInfo.InvariantCulture) <= decimal.Parse(baseline, CultureInfo.InvariantCulture),
                    "TARGET_EXCEEDS_BASE");
        }
        return fields;
    }

    static async Task<object> Read(Guid run, string code, LedgerDb db)
    {
        Authorize(db, code);
        var context = await Context(db, run);
        var history = await History(db, run, code);
        var schema = Schema(code, context["year"]!.GetValue<int>());
        var saved = history.FirstOrDefault(x => x.Str("action") == "FORM_SAVE")?["data"];
        var fields = saved?["fields"]?.Deserialize<Dictionary<string,string>>() ?? new();
        // Seed both years independently. A saved pair keeps its own explanations.
        if (code == "PAIR" && saved == null && context["prior"] is JsonNode older)
        {
            foreach (var (source, prefix) in new[] { (run, ""), (older.Id("run"), "prior_") })
            {
                var annual = (await History(db, source, "YEAR")).FirstOrDefault(x => x.Str("action") == "FORM_SAVE");
                if (annual?["data"]?["fields"] is JsonObject values)
                    foreach (var item in values) fields[prefix + item.Key] = item.Value?.ToString() ?? "";
            }
        }
        foreach (var field in schema)
        {
            var prior = field.Key.StartsWith("prior_");
            var profile = prior ? context["prior"]?["profile"] : context["profile"];
            fields.TryAdd(field.Key, profile?.Str(prior ? field.Key[6..] : field.Key) ?? "");
        }
        if (code == "PLAN" && saved == null && context["goal"] is JsonNode goal)
        {
            fields["measures"] = goal.Str("reason");
            fields["owner"] = goal["detail"]!.Str("Owner");
        }
        var revision = Revision(history.FirstOrDefault());
        var files = await db.Rows($"""
            select id,status,payload->>'kind' kind,payload->'form'->>'revision' revision
            from jobs where run_id={run} and payload->'form'->>'code'={code}
            order by due_at desc
            """);
        return new { schema, fields, revision, files, context, business = Identity.Business(db.Org),
            history = history.Select(x => new { action = x.Str("action"), revision = Revision(x),
                time = x.Str("occurred_at"), reason = x.Str("reason"), file = x["data"]!.Str("file"),
                place = x["data"]!.Str("place"), date = x["data"]!.Str("date"),
                signer = x["data"]!.Str("signer"), recipients = x["data"]!.Str("recipients") }) };
    }

    static async Task<IResult> Save(Guid run, string code, Draft input, LedgerDb db)
    {
        Authorize(db, code);
        var context = await Context(db, run);
        var history = await History(db, run, code);
        var last = history.FirstOrDefault();
        Require(input.Revision == Revision(last), "STALE_VERSION", 409);
        Require(last?.Str("action") != "FORM_ISSUE", "WITHDRAW_FIRST", 409);
        Require(code != "PAIR" || context["prior"] != null, "PRIOR_REQUIRED", 409);
        var schema = Schema(code, context["year"]!.GetValue<int>());
        var fields = Normalize(schema, input.Fields ?? new());
        var missing = schema.Where(f => fields[f.Key].Length == 0).Select(f => f.Key).ToArray();
        var revision = input.Revision + 1;
        var prior = code == "PAIR" ? context["prior"]!.Id("run") : (Guid?)null;
        var form = new { code, revision, fields, missing, prior };
        await db.Audit("FORM_SAVE", run, code, form);
        foreach (var kind in new[] { "FORM_DOCX", "FORM_XLSX" })
        {
            await db.Enqueue(Guid.NewGuid(), "RENDER", null, run, new
            {
                kind, template = $"vn3-{code}-{revision}", run, checksum = context.Str("checksum"), form
            });
        }
        return Results.Ok(new { revision, missing });
    }

    static async Task<IResult> Issue(Guid run, string code, HttpRequest request, LedgerDb db, Objects store)
    {
        Authorize(db, code);
        Require(request.HasFormContentType, "INVALID_REGISTER");
        var form = await request.ReadFormAsync();
        string Text(string key, int limit)
        {
            var value = form[key].ToString().Trim();
            Require(value.Length > 0 && value.Length <= limit && !value.Any(char.IsControl), "INVALID_REGISTER");
            return value;
        }
        var last = (await History(db, run, code)).FirstOrDefault();
        var revision = Revision(last);
        Require(last?.Str("action") == "FORM_SAVE" && Text("revision",10) == revision.ToString(), "STALE_VERSION", 409);
        Require(last!["data"]!["missing"]!.AsArray().Count == 0, "INCOMPLETE_FORM");
        if (code == "PAIR")
        {
            var context = await Context(db, run);
            Require(context["prior"]?.Str("run") == last["data"]!.Str("prior"), "PRIOR_CHANGED", 409);
        }
        Require(Text("confirmed", 5) == "yes", "SIGNATURE_REQUIRED");
        var number = Text("number", 80);
        var signer = Text("signer", 180);
        var recipients = Text("recipients", 500);
        var place = Text("place", 120);
        var date = Text("date", 10);
        Require(DateOnly.TryParseExact(date, "yyyy-MM-dd", out var issued) && issued <= DateOnly.FromDateTime(DateTime.Today),
            "INVALID_REGISTER");
        var key = number.Normalize().ToUpperInvariant();
        var duplicates = await db.Rows($"""
            select 1 from audit_logs where action='FORM_ISSUE'
              and (detail->>'body')::jsonb->'detail'->>'numberKey'={key} limit 1
            """);
        Require(duplicates.Count == 0, "NUMBER_USED", 409);
        var template = $"vn3-{code}-{revision}";
        var document = await db.One($"""
            select id from report_exports where run_id={run} and template_version={template} and kind='FORM_DOCX'
            """);
        var upload = form.Files.GetFile("file");
        Require(upload is {Length: > 12 and <= 20000000}, "INVALID_PDF");
        using var stream = new MemoryStream();
        await upload!.CopyToAsync(stream);
        var bytes = stream.ToArray();
        Require(bytes.AsSpan().StartsWith("%PDF-"u8) && bytes.AsSpan().LastIndexOf("%%EOF"u8) > 0, "INVALID_PDF");
        var file = Guid.NewGuid();
        var objectKey = $"{db.Org}/exports/{run}/{file}.pdf";
        var version = await store.Put(objectKey, bytes);
        var hash = SHA256.HashData(bytes);
        await db.Exec($"""
            insert into report_exports(org_id,id,run_id,kind,template_version,options_hash,object_key,version_id,sha256,created_by)
            values({db.Org},{file},{run},'SIGNED_PDF',{template},{Hash(key)},{objectKey},{version},{hash},{db.User})
            """);
        await db.Audit("FORM_ISSUE", run, number, new { code, revision, file, signer, recipients, place, date,
            numberKey = key, draft = document.Id(), hash = Hex(hash), test = !Identity.Business(db.Org) });
        return Results.Ok(new { file });
    }

    static async Task<IResult> Withdraw(Guid run, string code, Withdrawal input, LedgerDb db)
    {
        Authorize(db, code);
        var last = (await History(db, run, code)).FirstOrDefault();
        Require(last?.Str("action") == "FORM_ISSUE" && Revision(last) == input.Revision, "STALE_VERSION", 409);
        Require(!string.IsNullOrWhiteSpace(input.Reason) && input.Reason.Length <= 500, "REASON_REQUIRED");
        await db.Audit("FORM_WITHDRAW", run, input.Reason.Trim(), new { code, revision = input.Revision,
            file = last!["data"]!.Id("file") });
        return Results.Ok();
    }

    public static void Routes(RouteGroupBuilder api)
    {
        var forms = api.MapGroup("/runs/{run:guid}/forms/{code}");
        forms.MapGet("", Read);
        forms.MapPost("", Save);
        forms.MapPost("/issue", Issue);
        forms.MapPost("/withdraw", Withdraw);
    }
}
