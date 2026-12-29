// Native desktop storage: append-only filenames, authenticated contents and SHA-256 verification.
public static class LocalStore
{
    public static bool Enabled => !string.IsNullOrEmpty(Environment.GetEnvironmentVariable("CARBON_HOME"));
    static string PathFor(byte[] address) => Path.Combine(Secret("CARBON_HOME"),"files",Hex(address));
    static byte[] Address(string key,string version)=>Hash(key+"\n"+version);
    public static async Task<string> Put(string key,byte[] content,string? version=null)
    {
        version??=Guid.NewGuid().ToString("N");
        var address=Address(key,version);
        var path=PathFor(address);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        var encrypted=new byte[content.Length+28];
        RandomNumberGenerator.Fill(encrypted.AsSpan(0,12));
        using var aes=new AesGcm(Convert.FromHexString(Secret("STORE_KEY")),16);
        aes.Encrypt(encrypted.AsSpan(0,12),content,encrypted.AsSpan(28),encrypted.AsSpan(12,16),address);
        var tmp=path+"."+Guid.NewGuid().ToString("N");
        try {
            await using(var output=new FileStream(tmp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                await output.WriteAsync(encrypted);
                output.Flush(true);
            }
            File.Move(tmp,path,false);
        }finally{File.Delete(tmp);}
        return version;
    }
    public static async Task<byte[]> Read(JsonNode file)
    {
        var address=Address(file.Str("object_key"),file.Str("version_id"));
        try {
            var raw=await File.ReadAllBytesAsync(PathFor(address));
            Require(raw.Length>=28,"HASH_MISMATCH",503);
            var plain=new byte[raw.Length-28];
            using var aes=new AesGcm(Convert.FromHexString(Secret("STORE_KEY")),16);
            aes.Decrypt(raw.AsSpan(0,12),raw.AsSpan(28),raw.AsSpan(12,16),plain,address);
            Require(Hex(SHA256.HashData(plain))==file.Str("hash"),"HASH_MISMATCH",503);
            return plain;
        }
        catch (Exception e) when(e is IOException or CryptographicException){throw new Failure(503,"EVIDENCE_INTEGRITY");}
    }
}
