using System.Globalization;
using System.Text.RegularExpressions;

// Version 1 uses decimal text across the browser, JSON and PostgreSQL boundaries.
// Source factors are gross kg of the specified gas per activity unit.
public static class ExtensionBook
{
    public const string Version = "supplement-1";
    public record Item(string kind, string code, string date, string reference, string name,
        string quantity, string unit, string factor="", string basis="", string gas="CO2e",
        string gwp="1", string captured="0", string product="", string note="");
    public record Input(string year, string core, bool freight, Item[] items);
    public record Detail(Item item, string tonnes, string balance);
    public record Product(string code,string output,string unit,string total,string intensity,string[] missing);
    public record Good(string code,string cn,string tonnes,string direct,string indirect,string precursor,
                       string directPerTonne,string indirectPerTonne,string imported);
    public record Summary(Detail[] rows,Dictionary<string,string> scope3,string direct,string valueChain,
        string additional,string? combined,Product[] products,Good[] goods,
        Dictionary<string,string> balances,Dictionary<string,string> metrics,string[] warnings);
    public static readonly string[] Stages = ["RAW","MAKE","SHIP","USE","END"];
    public static readonly Dictionary<string,string> Indicators = new(){
        ["ENERGY"]="MWh",["WATER"]="m3",["EFFLUENT"]="m3",["WASTE"]="t",["RECYCLED"]="t",
        ["STAFF"]="person",["WOMEN"]="person",["TRAINING"]="h",["INJURY"]="case",
        ["BOARD"]="person",["INDEPENDENT"]="person",["ETHICS"]="case",["AUDIT"]="case"
    };
    static decimal Number(string? text)
    {
        if(text is null || !Regex.IsMatch(text,@"\A[0-9]{1,15}(\.[0-9]{1,12})?\z") ||
            !decimal.TryParse(text,NumberStyles.AllowDecimalPoint,CultureInfo.InvariantCulture,out var value))
            throw new Failure(422,"DECIMAL_REQUIRED");
        return value;
    }
    static string Print(decimal n)=>n.ToString("0.############################",CultureInfo.InvariantCulture);
    static string Ratio(decimal n, decimal d)=>Print(decimal.Round(n/d,12,MidpointRounding.ToEven));
    static bool Text(string? s)=>!string.IsNullOrWhiteSpace(s) && s==s.Trim() && !s.Any(char.IsControl);
    static void Check(Item i, string year)
    {
        Require(i!=null && new[]{i.kind,i.code,i.date,i.reference,i.name,i.quantity,i.unit,i.factor,i.basis,
            i.gas,i.gwp,i.captured,i.product,i.note}.All(v=>v!=null && v.Length<=600 && !v.Any(char.IsControl)),
            "INVALID_FIELDS");
        Require(Text(i!.name)&&Text(i.reference)&&Text(i.unit)&&Text(i.code)&&i.unit.Length<=50&&i.reference.Length<=160,
            "MISSING_EVIDENCE");
        Require(DateOnly.TryParseExact(i.date,"yyyy-MM-dd",CultureInfo.InvariantCulture,DateTimeStyles.None,out var when)
                && i.date[..4]==year,"OUTSIDE_PERIOD");
        if(i.kind is "PRODUCT" or "LCA" or "CBAM" or "CREDIT" or "QUOTA")
            Require(Text(i.product)&&i.product.Length<=80,"PRODUCT_REQUIRED");
    }
    static decimal Emission(Item i,decimal q)
    {
        Require(Text(i.basis),"FACTOR_SOURCE_REQUIRED");
        var ef=Number(i.factor);
        var gwp=Number(i.gwp);
        var recovered=Number(i.captured);
        Require(i.gas is "CO2e" or "CO2" or "CH4" or "N2O" or "PFC" or "HFC","INVALID_GAS");
        Require(i.gas is "CO2e" or "CO2" ? gwp==1 : gwp>1,"INVALID_GWP");
        Require(ef>0 && recovered<=q*ef && (recovered==0 || (i.gas=="CH4" && i.kind=="DIRECT" && Text(i.note))),
                "INVALID_RECOVERY");
        return (q*ef-recovered)*gwp/1000m;
    }
    public static Summary Calculate(Input data)
    {
        Require(data.items is {Length:<=10000},"TOO_MANY_ROWS");
        List<Detail> rows=[];
        HashSet<string> ids=new(StringComparer.OrdinalIgnoreCase);
        Dictionary<string,decimal> balances=[], metrics=[];
        Dictionary<string,string> labels=[];
        var scope=Enumerable.Range(1,15).ToDictionary(x=>x.ToString(CultureInfo.InvariantCulture),_=>0m);
        HashSet<string> covered=[];
        List<string> warnings=[];
        decimal direct=0;
        foreach(var i in data.items!.OrderBy(x=>x?.date,StringComparer.Ordinal))
        {
            Check(i,data.year);
            Require(ids.Add(Json(new[]{i.kind,i.code,i.reference,i.product,i.gas})),"DUPLICATE_REFERENCE");
            var q=Number(i.quantity);
            decimal? tonnes=null,balance=null;
            switch(i.kind)
            {
                case "DIRECT":
                    Require(i.code is "WATER" or "WASTE" or "PROCESS","INVALID_SOURCE");
                    tonnes=Emission(i,q);
                    direct+=tonnes.Value;
                    break;
                case "S3":
                    Require(scope.ContainsKey(i.code),"INVALID_CATEGORY");
                    Require(i.code is not ("4" or "9") || !data.freight || Text(i.note),"FREIGHT_OVERLAP");
                    tonnes=Emission(i,q);
                    scope[i.code]+=tonnes.Value;
                    covered.Add(i.code);
                    break;
                case "EXCLUDED":
                    Require(scope.ContainsKey(i.code)&&Text(i.note)&&q==0&&!covered.Contains(i.code),"INVALID_EXCLUSION");
                    covered.Add(i.code);
                    break;
                case "PRODUCT":
                    Require(i.code=="OUTPUT" && q>0,"INVALID_OUTPUT");
                    break;
                case "LCA":
                    Require(Stages.Contains(i.code),"INVALID_STAGE");
                    tonnes=Emission(i,q);
                    break;
                case "QUOTA":
                case "CREDIT":
                    Require(i.code is "OPEN" or "IN" or "OUT" or "USE" or "CANCEL" && q>0&&i.unit=="tCO2e",
                        "INVALID_MOVEMENT");
                    var lot=i.kind+"/"+i.product.ToUpperInvariant();
                    Require(!labels.ContainsKey(lot)||labels[lot]==i.name,"LOT_MISMATCH");
                    labels[lot]=i.name;
                    Require(i.code!="OPEN" || !balances.ContainsKey(lot),"INVALID_OPENING");
                    balance=balances[lot]=balances.GetValueOrDefault(lot)+(i.code is "IN" or "OPEN"?q:-q);
                    Require(balance>=0,"INSUFFICIENT_BALANCE");
                    break;
                case "ESG":
                    Require(Indicators.GetValueOrDefault(i.code)==i.unit,"INVALID_INDICATOR");
                    if(i.unit is "case" or "person")Require(q==decimal.Truncate(q),"INVALID_COUNT");
                    if(i.unit=="person")Require(!metrics.ContainsKey(i.code),"ONE_CENSUS");
                    metrics[i.code]=metrics.GetValueOrDefault(i.code)+q;
                    break;
                case "CBAM":
                    Require(Text(i.basis)&&Text(i.note),"CBAM_BASIS");
                    if(i.code=="OUTPUT")Require(q>0 && i.unit=="t" && Regex.IsMatch(i.note,@"\A[0-9]{8}([0-9]{2})?\z"),"INVALID_CN");
                    else if(i.code=="IMPORT")Require(i.unit=="t","INVALID_OUTPUT");
                    else Require(i.code is "DIRECT" or "INDIRECT" or "PRECURSOR" && i.unit=="tCO2e","INVALID_CBAM");
                    break;
                default: throw new Failure(422,"INVALID_KIND");
            }
            rows.Add(new(i,tonnes is null?"":Print(tonnes.Value),balance is null?"":Print(balance.Value)));
        }
        foreach(var x in data.items.Where(i=>i.kind=="EXCLUDED"))
            Require(!data.items.Any(y=>y.kind=="S3" && y.code==x.code),"INVALID_EXCLUSION");
        var gaps=scope.Keys.Except(covered).ToArray();
        if(gaps.Length>0) warnings.Add("Scope 3 chưa rà soát nhóm "+string.Join(", ",gaps));
        if(data.freight)warnings.Add("Cước vận tải trong sổ gốc được giữ riêng. Đối chiếu ranh giới nhóm 4 và 9.");
        List<Product> products=[];
        foreach(var g in data.items.Where(i=>i.kind is "PRODUCT" or "LCA").GroupBy(i=>i.product))
        {
            var amounts=g.Where(i=>i.kind=="PRODUCT").ToArray();
            Require(amounts.Length==1,"PRODUCT_OUTPUT_REQUIRED");
            var output=amounts[0];
            var total=g.Where(i=>i.kind=="LCA").Sum(i=>Emission(i,Number(i.quantity)));
            var missing=Stages.Except(g.Select(i=>i.code)).ToArray();
            if(missing.Length>0)warnings.Add("Chưa đủ 5 giai đoạn vòng đời cho "+g.Key);
            products.Add(new(g.Key,output.quantity,output.unit,Print(total),Ratio(total,Number(output.quantity)),missing));
        }
        List<Good> goods=[];
        foreach(var g in data.items.Where(i=>i.kind=="CBAM").GroupBy(i=>i.product))
        {
            var outputs=g.Where(i=>i.code=="OUTPUT").ToArray();
            Require(outputs.Length==1,"CBAM_OUTPUT_REQUIRED");
            decimal Sum(string code)=>g.Where(x=>x.code==code).Sum(x=>Number(x.quantity));
            var q=Sum("OUTPUT");
            var d=Sum("DIRECT");
            var p=Sum("PRECURSOR");
            var ind=Sum("INDIRECT");
            if(new[]{"DIRECT","INDIRECT","IMPORT","PRECURSOR"}.Except(g.Select(i=>i.code)).Any())
                warnings.Add("CBAM thiếu thành phần cho "+g.Key+". Cần khai rõ cả giá trị bằng 0.");
            goods.Add(new(g.Key,outputs[0].note,Print(q),Print(d),Print(ind),Print(p),Ratio(d+p,q),Ratio(ind,q),Print(Sum("IMPORT"))));
        }
        foreach(var pair in new[]{("WOMEN","STAFF"),("INDEPENDENT","BOARD"),("RECYCLED","WASTE")})
            if(metrics.TryGetValue(pair.Item1,out var n)&&metrics.TryGetValue(pair.Item2,out var d)){
                Require(n<=d,"INVALID_SUBTOTAL");
                if(d>0)metrics[pair.Item1+"_PCT"]=decimal.Round(n*100/d,4);
            }
        if(metrics.Count>0 && Indicators.Keys.Except(metrics.Keys).Any())
            warnings.Add("ESG chưa nhập chỉ tiêu "+string.Join(", ",Indicators.Keys.Except(metrics.Keys)));
        var extra=direct+scope.Values.Sum();
        var totals=scope.Where(x=>data.items.Any(i=>i.kind=="S3"&&i.code==x.Key)).ToDictionary(x=>x.Key,x=>Print(x.Value));
        return new(rows.ToArray(),totals,Print(direct),Print(scope.Values.Sum()),Print(extra),
            data.core==""?null:Print(decimal.Parse(data.core,CultureInfo.InvariantCulture)+extra),
            products.ToArray(),goods.ToArray(),balances.ToDictionary(x=>x.Key,x=>Print(x.Value)),
            metrics.ToDictionary(x=>x.Key,x=>Print(x.Value)),warnings.ToArray());
    }
}
