import { createHash, createHmac, randomUUID } from "node:crypto";

function hmac(key: Buffer | string, value: string) {
  return createHmac("sha256", key).update(value, "utf8").digest();
}
function sha256(value: string) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}
function encode(value: string) {
  return encodeURIComponent(value).replace(/[!'()*]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase());
}
export function storageReady() {
  return Boolean(process.env.NEON_STORAGE_ENDPOINT && process.env.NEON_STORAGE_REGION &&
    process.env.NEON_STORAGE_BUCKET && process.env.NEON_STORAGE_ACCESS_KEY_ID &&
    process.env.NEON_STORAGE_SECRET_ACCESS_KEY);
}
export function createStorageUrl(workspaceId: string, fileName: string, operation: "PUT" | "GET", contentType?: string) {
  const endpoint = process.env.NEON_STORAGE_ENDPOINT!;
  const region = process.env.NEON_STORAGE_REGION!;
  const bucket = process.env.NEON_STORAGE_BUCKET!;
  const accessKey = process.env.NEON_STORAGE_ACCESS_KEY_ID!;
  const secretKey = process.env.NEON_STORAGE_SECRET_ACCESS_KEY!;
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0,120) || "file";
  const key = operation === "PUT" ? workspaceId + "/" + randomUUID() + "-" + safeName : fileName;
  const url = new URL(endpoint);
  const path = "/" + encode(bucket) + "/" + key.split("/").map(encode).join("/");
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0,8);
  const scope = dateStamp + "/" + region + "/s3/aws4_request";
  const headers = contentType ? "content-type:" + contentType.trim() + "\nhost:" + url.host + "\n" : "host:" + url.host + "\n";
  const signedHeaders = contentType ? "content-type;host" : "host";
  const params: Record<string,string> = {
    "X-Amz-Algorithm":"AWS4-HMAC-SHA256",
    "X-Amz-Credential":accessKey + "/" + scope,
    "X-Amz-Date":amzDate,
    "X-Amz-Expires":"900",
    "X-Amz-SignedHeaders":signedHeaders
  };
  const canonicalQuery = Object.keys(params).sort().map(k=>encode(k)+"="+encode(params[k])).join("&");
  const canonicalRequest = [operation,path,canonicalQuery,headers,signedHeaders,"UNSIGNED-PAYLOAD"].join("\n");
  const stringToSign = ["AWS4-HMAC-SHA256",amzDate,scope,sha256(canonicalRequest)].join("\n");
  const kDate=hmac("AWS4"+secretKey,dateStamp);
  const kRegion=hmac(kDate,region);
  const kService=hmac(kRegion,"s3");
  const kSigning=hmac(kService,"aws4_request");
  const signature=createHmac("sha256",kSigning).update(stringToSign,"utf8").digest("hex");
  const signedUrl=url.origin+path+"?"+canonicalQuery+"&X-Amz-Signature="+signature;
  return {key,url:signedUrl,method:operation,expiresIn:900,headers:contentType?{"content-type":contentType}:{},expiresAt:new Date(now.getTime()+900000).toISOString()};
}
