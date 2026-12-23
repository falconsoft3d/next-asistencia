import { api } from "./api";
import { toJpegBase64 } from "./photo";
import type { Meeting } from "./types";

// 'YYYY-MM-DDTHH:MM' (hora local que devuelve la API) → 'DD/MM/YYYY HH:MM'
export function formatMeetingDate(value: string) {
  if (!value) return "";
  const [date, time] = value.split("T");
  const [y, m, d] = date.split("-");
  return `${d}/${m}/${y}${time ? ` ${time}` : ""}`;
}

// Mismo límite que el servidor (MEETING_ATTACHMENT_MAX_BYTES)
export const MEETING_ATTACHMENT_MAX_BYTES = 15 * 1024 * 1024;

export function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

// Las fotos de la cámara se reducen como en el resto de la app; el resto de archivos van tal cual
async function encode(file: File): Promise<{ name: string; data: string }> {
  if (/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type)) {
    try {
      return { name: file.name.replace(/\.[^.]+$/, "") + ".jpg", data: await toJpegBase64(file) };
    } catch {
      // formato que el navegador no sabe abrir: se sube el original
    }
  }
  return { name: file.name, data: await readBase64(file) };
}

export function oversizedFile(files: File[]) {
  return files.find((f) => !f.type.startsWith("image/") && f.size > MEETING_ATTACHMENT_MAX_BYTES);
}

export async function uploadMeetingFiles(meetingId: number, files: File[], token: string | null) {
  const encoded = [];
  for (const file of files) encoded.push(await encode(file));
  return api.post<{ status: "ok"; meeting: Meeting }>(
    `/api/asistencia/reuniones/${meetingId}/adjuntos`,
    { files: encoded },
    token
  );
}
