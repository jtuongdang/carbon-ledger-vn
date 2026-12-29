using static ExtensionBook;
static class ExchangeTests
{
    class Feed : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,CancellationToken token){
            var apiKey = request.Headers.TryGetValues("X-API-Key",out var values);
            if(apiKey){
                if(values!.Single()!="qa" || request.Headers.Authorization!=null || request.RequestUri?.AbsolutePath!="/docs/2.pdf")
                    throw new Exception("Unexpected key header or document path");
            } else if(request.Headers.Authorization?.Scheme!="Bearer" || request.Headers.Authorization.Parameter!="qa" ||
                request.RequestUri?.AbsolutePath!="/invoices/1")
                throw new Exception("Unexpected request");
            return Task.FromResult(new HttpResponseMessage(System.Net.HttpStatusCode.OK){ Content=new StringContent("<invoice/>") });
        }
    }
    public static async Task Run(){
        static void Reject(Action test,string code){
            try{test(); throw new Exception("Expected "+code);}catch(Failure e) when(e.Message==code){}
        }
        using var http=new HttpClient(new Feed());
        var xml=await Exchange.Read(new("https://erp.invalid/invoices/{number}","qa",enabled:true),"/1",http);
        if(System.Text.Encoding.UTF8.GetString(xml)!="<invoice/>") throw new Exception();
        await Exchange.Read(new("https://erp.invalid/docs/{number}.pdf","qa","pdf",true,"x-api-key"),"/2",http);
        try {
            await Exchange.Read(new("https://erp.invalid/invoices","qa"),"/1",http);
            throw new Exception("Disabled adapter made a request");
        } catch(Failure e) when(e.Message=="NOT_CONFIGURED") {}
        Console.WriteLine("PASS explicit enable, Bearer, X-API-Key and configurable number placeholder");
        var pdf=Exchange.SapPdf("""{"d":{"GetPDF":{"__metadata":{"type":"API_BILLING_DOCUMENT_SRV.GetPDFResult"},"BillingDocumentBinary":"JVBERi0="}}}"""u8.ToArray());
        if(pdf.Length!=5)throw new Exception();
        foreach(var answer in new[]{"","[]","null","<html/>","""{"d":{}}""","""{"d":{"GetPDF":"JVBERi0="}}""",
            """{"d":{"GetPDF":{"BillingDocumentBinary":"%"}}}""","""{"d":{"GetPDF":{"BillingDocumentBinary":"QUJD"}}}"""})
            Reject(()=>Exchange.SapPdf(System.Text.Encoding.UTF8.GetBytes(answer)),"INVALID_PDF");
        var rate=new Exchange.Rate("S3","3","kWh","CO2e","0.2","1",new(2026,1,1),new(2026,12,31),"QA only");
        Exchange.Validate(new(1,[rate]));
        Reject(()=>Exchange.Validate(new(1,[rate,rate])),"RATE_OVERLAP");
        var dir=Directory.CreateTempSubdirectory();
        try{
            var file=Path.Combine(dir.FullName,"sample.clsync");
            var key=System.Security.Cryptography.RandomNumberGenerator.GetBytes(32);
            var packet=new Exchange.Packet("QA","Plant","2026","v1",2,[new Item("ESG","STAFF","2026-01-01","qa","staff","10","person")]);
            Exchange.Store(file,key,"QA",packet,"");
            if(Exchange.Load(file,key,"QA")?.items[0]!=packet.items[0])throw new Exception();
            Reject(()=>Exchange.Store(file,key,"QA",packet,""),"SHARE_CONFLICT");
            Reject(()=>Exchange.Load(file,key,"other"),"INVALID_PACKET");
            Exchange.Store(file,key,"QA",packet with {digest="v2"},"v1");
            var bytes=File.ReadAllBytes(file);
            bytes[^1]^=1;
            File.WriteAllBytes(file,bytes);
            Reject(()=>Exchange.Load(file,key,"QA"),"INVALID_PACKET");
        }finally{dir.Delete(true);}
        Console.WriteLine("PASS mock API read, SAP PDF parser, factor coverage, encrypted share CAS and tamper rejection");
    }
}
