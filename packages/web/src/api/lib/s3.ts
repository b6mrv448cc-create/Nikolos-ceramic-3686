import { S3Client, PutObjectCommand, DeleteObjectCommand, GetObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

export const s3 = new S3Client({
  region: "auto",
  endpoint: process.env.S3_ENDPOINT,
  forcePathStyle: false,
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY_ID!,
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY!,
  },
});

const BUCKET = process.env.S3_BUCKET!;

/** Presigned PUT url for direct client -> storage upload. */
export async function presignUpload(key: string, contentType: string, expiresIn = 600) {
  return getSignedUrl(
    s3,
    new PutObjectCommand({ Bucket: BUCKET, Key: key, ContentType: contentType }),
    { expiresIn },
  );
}

/** Presigned GET url — this bucket rejects unsigned reads, so every read needs a fresh signed url. */
export async function presignGet(key: string, expiresIn = 6 * 60 * 60) {
  return getSignedUrl(s3, new GetObjectCommand({ Bucket: BUCKET, Key: key }), { expiresIn });
}

export async function deleteObject(key: string) {
  await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: key }));
}

/** Raw bytes of a stored object — used server-side to decode/resize an original into derivatives. */
export async function getObjectBuffer(key: string): Promise<Buffer> {
  const res = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));
  const bytes = await res.Body!.transformToByteArray();
  return Buffer.from(bytes);
}

/** True if the key already exists in storage (used to cache generated derivatives — generate once, reuse after). */
export async function objectExists(key: string): Promise<boolean> {
  try {
    await s3.send(new HeadObjectCommand({ Bucket: BUCKET, Key: key }));
    return true;
  } catch {
    return false;
  }
}

/** Uploads a derived/generated object (e.g. a resized JPEG) straight from the server, no presigning needed. */
export async function putObject(key: string, body: Buffer, contentType: string) {
  await s3.send(new PutObjectCommand({ Bucket: BUCKET, Key: key, Body: body, ContentType: contentType }));
}

/** A stored image is either a legacy local path (starts with "/") or an S3 object key (starts with "products/"). */
export function isS3Key(img: string | undefined | null): boolean {
  return !!img && !img.startsWith("/") && !img.startsWith("http");
}

export async function resolveImageUrl(img: string | undefined | null): Promise<string> {
  if (!img) return "";
  if (!isS3Key(img)) return img; // legacy /public path or already a full url — pass through
  return presignGet(img);
}
