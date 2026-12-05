import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, HeadBucketCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
function env() {
  const e = process.env, a = e.CLOUDFLARE_R2_ACCOUNT_ID, id = e.CLOUDFLARE_R2_ACCESS_KEY_ID, sec = e.CLOUDFLARE_R2_SECRET_ACCESS_KEY, bucket = e.CLOUDFLARE_R2_BUCKET_NAME, pub = e.CLOUDFLARE_R2_PUBLIC_URL;
  if (!a || !id || !sec || !bucket || !pub) throw new Error("STORAGE_NOT_CONFIGURED");
  return { a, id, sec, bucket, pub };
}
const client = () => { const c = env(); return { c, s3: new S3Client({ region: "auto", endpoint: `https://${c.a}.r2.cloudflarestorage.com`, credentials: { accessKeyId: c.id, secretAccessKey: c.sec } }) }; };
export async function presignPut(key: string, mime: string, size: number) {
  const { c, s3 } = client();
  return { uploadUrl: await getSignedUrl(s3, new PutObjectCommand({ Bucket: c.bucket, Key: key, ContentType: mime, ContentLength: size }), { expiresIn: 300 }), fileUrl: `${c.pub.replace(/\/$/, "")}/${key}` };
}
export async function presignGet(key: string) {
  const { c, s3 } = client();
  return getSignedUrl(s3, new GetObjectCommand({ Bucket: c.bucket, Key: key }), { expiresIn: 300 });
}
export async function readObject(key: string) {
  const { c, s3 } = client();
  const response = await s3.send(new GetObjectCommand({ Bucket: c.bucket, Key: key }));
  if (!response.Body) throw new Error("STORAGE_OBJECT_EMPTY");
  return Buffer.from(await response.Body.transformToByteArray());
}
export async function deleteObject(key: string) { const { c, s3 } = client(); await s3.send(new DeleteObjectCommand({ Bucket: c.bucket, Key: key })); }
export async function testStorage() { const { c, s3 } = client(); await s3.send(new HeadBucketCommand({ Bucket: c.bucket })); }
