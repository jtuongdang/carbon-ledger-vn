using Amazon.S3;
using Amazon.S3.Model;

public class Objects
{
    const string Bucket = "carbon-evidence";
    readonly AmazonS3Client? client = LocalStore.Enabled ? null : new AmazonS3Client("carbon", Secret("S3_PASS"), new AmazonS3Config
    {
        ServiceURL = "http://minio:9000",
        AuthenticationRegion = "us-east-1",
        ForcePathStyle = true
    });
    public async Task Init()
    {
        if (LocalStore.Enabled) return;
        if (!(await client!.ListBucketsAsync()).Buckets.Any(b => b.BucketName == Bucket))
            await client.PutBucketAsync(new PutBucketRequest { BucketName = Bucket, ObjectLockEnabledForBucket = true });
    }
    public async Task<string> Put(string key, byte[] content)
    {
        if (LocalStore.Enabled) return await LocalStore.Put(key, content);
        using var stream = new MemoryStream(content);
        var response = await client!.PutObjectAsync(new PutObjectRequest
        {
            BucketName = Bucket,
            Key = key,
            InputStream = stream,
            UseChunkEncoding = false,
            ObjectLockMode = "COMPLIANCE",
            ObjectLockRetainUntilDate = DateTime.UtcNow.AddDays(7),
            MD5Digest = Convert.ToBase64String(MD5.HashData(content))
        });
        Require(!string.IsNullOrEmpty(response.VersionId), "VERSION_REQUIRED", 503);
        return response.VersionId;
    }
    public async Task<byte[]> Read(JsonNode file)
    {
        if (LocalStore.Enabled) return await LocalStore.Read(file);
        using var response = await client!.GetObjectAsync(new GetObjectRequest
        {
            BucketName = Bucket,
            Key = file.Str("object_key"),
            VersionId = file.Str("version_id")
        });
        using var output = new MemoryStream();
        await response.ResponseStream.CopyToAsync(output);
        var bytes = output.ToArray();
        Require(Hex(SHA256.HashData(bytes)) == file.Str("hash"), "HASH_MISMATCH", 503);
        return bytes;
    }
}
