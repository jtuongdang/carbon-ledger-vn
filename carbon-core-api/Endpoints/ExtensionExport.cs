using System.IO.Compression;
using System.Xml.Linq;
using static ExtensionBook;

public static class ExtensionExport
{
    // Operator template v1.0. Only this reviewed revision has a known input map.
    const string TemplateHash="744194f601befd2cb0f5c086e7301e0d3713d9e315808854bf828a228772fc44";
    public static byte[] OperatorTemplate(byte[] original,string company,string facility,string year,IEnumerable<string> codes)
    {
        Require(year=="2026" && Hex(SHA256.HashData(original))==TemplateHash,"TEMPLATE_VERSION");
        Require(company.Length is >0 and <=70 && facility.Length is >0 and <=256,"TEMPLATE_LENGTH");
        using var stream=new MemoryStream();
        stream.Write(original);
        stream.Position=0;
        using(var package=new ZipArchive(stream,ZipArchiveMode.Update,true)){
            XNamespace ns="http://schemas.openxmlformats.org/spreadsheetml/2006/main";
            void Fill(int index,Action<Dictionary<string,XElement>> apply){
                var entry=package.GetEntry("xl/worksheets/sheet"+index+".xml")!;
                using var target=entry.Open();
                var xml=XDocument.Load(target,LoadOptions.PreserveWhitespace);
                var cells=xml.Descendants(ns+"c").ToDictionary(x=>x.Attribute("r")!.Value);
                apply(cells);
                target.Position=0;
                target.SetLength(0);
                xml.Save(target,SaveOptions.DisableFormatting);
            }
            void Name(XElement cell,string value){
                Require(!cell.HasElements,"TEMPLATE_VERSION");
                cell.SetAttributeValue("t","inlineStr");
                cell.Add(new XElement(ns+"is",new XElement(ns+"t",value)));
            }
            Fill(5,cells=>{ Name(cells["I28"],company); Name(cells["I43"],facility); });
            Fill(8,cells=>{
                foreach(var code in codes.Distinct()){
                    var matches=cells.Where(x=>x.Key.StartsWith("X",StringComparison.Ordinal) &&
                         x.Value.Element(ns+"v")?.Value==code && int.TryParse(x.Key[1..],out _)).ToList();
                    Require(matches.Count==1,"UNKNOWN_CN");
                    var cell=cells["L"+matches[0].Key[1..]];
                    Require(!cell.HasElements,"TEMPLATE_VERSION");
                    cell.SetAttributeValue("t","b");
                    cell.Add(new XElement(ns+"v","1"));
                }
            });
            var book=package.GetEntry("xl/workbook.xml")!;
            using var file=book.Open();
            var doc=XDocument.Load(file,LoadOptions.PreserveWhitespace);
            doc.Root!.Element(ns+"calcPr")!.SetAttributeValue("fullCalcOnLoad","1");
            file.Position=0; file.SetLength(0);
            doc.Save(file,SaveOptions.DisableFormatting);
        }
        return stream.ToArray();
    }
    static string CsvField(string value){
        var s=value.TrimStart();
        if(s.Length>0 && "=+-@".Contains(s[0]))value="'"+value;
        return "\""+value.Replace("\"","\"\"")+"\"";
    }
    public static byte[] Export(JsonNode version, string label){
        var snapshot=version["snapshot"]!;
        var report=snapshot["report"]!.Deserialize<Summary>()!;
        var b=new StringBuilder("\uFEFF");
        void Row(params string[] values)=>b.AppendLine(string.Join(",",values.Select(CsvField)));
        Row("Phân loại", label);
        Row("Cơ sở",snapshot["core"]!.Str("facility"),"Năm",snapshot["core"]!.Str("year"));
        Row("Phiên bản",version.Str("revision"),"Trạng thái",version.Str("state"),"SHA-256",version.Str("digest"));
        Row("Sổ gốc đã khóa (tCO2e)",snapshot["core"]!.Str("total"),"SHA-256",snapshot["core"]!.Str("checksum"));
        Row("Trực tiếp bổ sung",report.direct,"Chuỗi giá trị bổ sung",report.valueChain,"Tổng tham khảo",report.combined??"Sổ gốc chưa khóa");
        foreach(var item in report.warnings)Row("Cảnh báo",item);
        foreach(var item in report.scope3)Row("Scope 3 bổ sung",item.Key,item.Value,"tCO2e");
        foreach(var item in report.balances)Row("Số dư",item.Key,item.Value,"tCO2e");
        foreach(var item in report.metrics)Row("ESG",item.Key,item.Value,Indicators.GetValueOrDefault(item.Key,"%"));
        Row("Vòng đời","Sản lượng","Đơn vị","tCO2e","tCO2e/đơn vị","Thiếu");
        foreach(var p in report.products)Row(p.code,p.output,p.unit,p.total,p.intensity,string.Join(" ",p.missing));
        Row("CBAM nội bộ","CN","Sản xuất (t)","Trực tiếp","Gián tiếp","Tiền chất trực tiếp","SEE trực tiếp","SEE gián tiếp","Nhập khẩu (t)");
        foreach(var g in report.goods)Row(g.code,g.cn,g.tonnes,g.direct,g.indirect,g.precursor,g.directPerTonne,g.indirectPerTonne,g.imported);
        Row("Phân hệ","Mã","Ngày","Chứng từ","Diễn giải","Lượng","Đơn vị","Hệ số","Căn cứ","Khí","GWP","Thu hồi","Lô/SP","Ghi chú","tCO2e","Số dư");
        foreach(var line in report.rows){
            var i=line.item;
            Row(i.kind,i.code,i.date,i.reference,i.name,i.quantity,i.unit,i.factor,i.basis,i.gas,i.gwp,i.captured,i.product,i.note,line.tonnes,line.balance);
        }
        return Encoding.UTF8.GetBytes(b.ToString());
    }
    public static void Routes(RouteGroupBuilder api){
        api.MapGet("/periods/{period:guid}/supplement/export/{revision:int}/{format}",async Task<IResult>(
            Guid period,int revision,string format,LedgerDb db)=>{
            db.Allow("HSE_MANAGER");
            var current=await ExtensionsApi.Latest(db,period,revision)??throw new Failure(404,"NOT_FOUND");
            Require(current["revision"]!.GetValue<int>()==revision,"NOT_FOUND",404);
            ExtensionsApi.Verify(current);
            var filename="CarbonLedger-"+period.ToString("N")+"-v"+revision;
            var label = Identity.Business(db.Org) ? "ĐỐI CHIẾU NỘI BỘ" : "DỮ LIỆU THỬ · ĐỐI CHIẾU NỘI BỘ";
            if(format=="csv")return Results.File(Export(current,label),"text/csv; charset=utf-8",filename+".csv");
            if(format=="json"){
                current["classification"]=label;
                return Results.File(Encoding.UTF8.GetBytes(Json(current)),"application/json",filename+".json");
            }
            Require(format=="cbam"&&current.Str("state")=="ACCEPTED","REVIEW_REQUIRED",409);
            var core=current["snapshot"]!["core"]!;
            var goods=current["snapshot"]!["report"]!["goods"]!.Deserialize<Good[]>()!;
            Require(goods.Length>0&&core.Str("year")=="2026","TEMPLATE_VERSION");
            var company=await db.One($"select name from clients_for({db.User}) where id={db.Org}");
            var source=LocalStore.Enabled?Path.Combine(Path.GetDirectoryName(Secret("CARBON_HOME"))!,"connections","CBAM-2026.xlsx"):"";
            Require(File.Exists(source),"TEMPLATE_MISSING");
            var original=await File.ReadAllBytesAsync(source);
            return Results.File(OperatorTemplate(original,company.Str("name"),core.Str("facility"),core.Str("year"),goods.Select(x=>x.cn)),
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",filename+"-CBAM-DRAFT.xlsx");
        });
    }
}
