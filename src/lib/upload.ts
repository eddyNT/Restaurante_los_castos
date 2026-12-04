import "server-only";
import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import { randomBytes } from "crypto";
import { list, put } from "@vercel/blob";

// Almacenamiento de imágenes:
// - En Vercel (hay BLOB_READ_WRITE_TOKEN) se guardan en Vercel Blob, porque Vercel no conserva archivos en disco.
// - En local (sin token) se guardan en la carpeta /uploads.
// Las URLs guardadas en la base no cambian: /api/files/{nombre} y /api/comprobantes/{nombre}.
export const UPLOAD_DIR = path.join(process.cwd(), "uploads");
// Comprobantes de pago: carpeta aparte que no sirve /api/files, solo /api/comprobantes con permiso
export const PROOF_DIR = path.join(UPLOAD_DIR, "comprobantes");

const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const MAX_BYTES = 3 * 1024 * 1024;

type Kind = "public" | "proof";
const blobEnabled = () => Boolean(process.env.BLOB_READ_WRITE_TOKEN);
const blobPath = (kind: Kind, name: string) => `${kind === "proof" ? "comprobantes" : "imagenes"}/${name}`;

export async function saveImage(file: File | null, kind: Kind = "public"): Promise<string | null> {
  if (!file || file.size === 0) return null;
  const ext = TYPES[file.type];
  if (!ext) throw new Error("La imagen debe ser JPG, PNG o WEBP.");
  if (file.size > MAX_BYTES) throw new Error("La imagen no puede pesar más de 3 MB.");
  // Los comprobantes llevan más azar en el nombre para que su URL de almacenamiento no se pueda adivinar
  const name = `${Date.now()}-${randomBytes(kind === "proof" ? 20 : 6).toString("hex")}.${ext}`;
  const data = Buffer.from(await file.arrayBuffer());

  if (blobEnabled()) {
    await put(blobPath(kind, name), data, { access: "public", contentType: file.type, addRandomSuffix: false });
  } else {
    const dir = kind === "proof" ? PROOF_DIR : UPLOAD_DIR;
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, name), data);
  }
  return kind === "proof" ? `/api/comprobantes/${name}` : `/api/files/${name}`;
}

// Lee una imagen guardada (de Vercel Blob o del disco). Devuelve null si no existe.
export async function readImage(name: string, kind: Kind = "public"): Promise<Buffer | null> {
  try {
    if (blobEnabled()) {
      const pathname = blobPath(kind, name);
      const { blobs } = await list({ prefix: pathname, limit: 1 });
      const blob = blobs.find((b) => b.pathname === pathname);
      if (!blob) return null;
      const res = await fetch(blob.url, { cache: "no-store" });
      return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
    }
    return await readFile(path.join(kind === "proof" ? PROOF_DIR : UPLOAD_DIR, name));
  } catch {
    return null;
  }
}
