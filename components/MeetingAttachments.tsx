"use client";

import { useRef, useState } from "react";
import { Alert, Subtitle } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { MEETING_ATTACHMENT_MAX_BYTES, formatMeetingDate, formatSize, oversizedFile, uploadMeetingFiles } from "@/lib/meeting";
import type { Meeting, MeetingAttachment } from "@/lib/types";

function icon(mimetype: string) {
  if (mimetype.startsWith("image/")) return "🖼️";
  if (mimetype === "application/pdf") return "📄";
  if (/sheet|excel|csv/.test(mimetype)) return "📊";
  if (/word|document|text/.test(mimetype)) return "📝";
  return "📎";
}

export function MeetingAttachments({
  meeting,
  token,
  onChange,
}: {
  meeting: Meeting;
  token: string | null;
  onChange: (meeting: Meeting) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const attachments = meeting.attachments || [];

  async function handleFiles(list: FileList | null) {
    const files = Array.from(list || []);
    if (inputRef.current) inputRef.current.value = "";
    if (files.length === 0) return;
    const big = oversizedFile(files);
    if (big) {
      setError(`«${big.name}» supera el máximo de ${MEETING_ATTACHMENT_MAX_BYTES / (1024 * 1024)} MB`);
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const res = await uploadMeetingFiles(meeting.id, files, token);
      onChange(res.meeting);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "No se pudo subir el archivo");
    } finally {
      setUploading(false);
    }
  }

  async function open(att: MeetingAttachment, download: boolean) {
    // En iOS window.open tras un await se bloquea: se abre la pestaña antes de pedir el archivo
    const tab = download ? null : window.open("", "_blank");
    setBusyId(att.id);
    try {
      const blob = await api.blob(`/api/asistencia/reuniones/${meeting.id}/adjuntos/${att.id}`, token);
      const url = URL.createObjectURL(blob);
      if (download) {
        const a = document.createElement("a");
        a.href = url;
        a.download = att.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
      } else if (tab) {
        tab.location.href = url;
      } else {
        window.location.assign(url);
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      tab?.close();
      setError(err instanceof ApiError ? err.message : "No se pudo abrir el archivo");
    } finally {
      setBusyId(null);
    }
  }

  async function remove(att: MeetingAttachment) {
    if (!confirm(`¿Borrar «${att.name}»?`)) return;
    setBusyId(att.id);
    setError(null);
    try {
      const res = await api.post<{ status: "ok"; meeting: Meeting }>(
        `/api/asistencia/reuniones/${meeting.id}/adjuntos/${att.id}/borrar`,
        {},
        token
      );
      onChange(res.meeting);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "No se pudo borrar el archivo");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <Subtitle>Adjuntos ({attachments.length})</Subtitle>
      {attachments.map((att) => (
        <div key={att.id} className="flex items-center gap-3 rounded-lg border border-slate-200 p-3 text-sm">
          <span className="text-xl" aria-hidden>
            {icon(att.mimetype)}
          </span>
          <button
            type="button"
            onClick={() => open(att, false)}
            disabled={busyId === att.id}
            className="min-w-0 flex-1 text-left"
          >
            <p className="truncate font-medium text-blue-700 hover:underline">{att.name}</p>
            <p className="truncate text-xs text-slate-500">
              {formatSize(att.size)}
              {att.uploaded_by ? ` · ${att.uploaded_by}` : ""}
              {att.date ? ` · ${formatMeetingDate(att.date)}` : ""}
            </p>
          </button>
          <button
            type="button"
            onClick={() => open(att, true)}
            disabled={busyId === att.id}
            className="text-xs font-medium text-slate-600 hover:underline"
          >
            Descargar
          </button>
          {att.can_delete ? (
            <button
              type="button"
              onClick={() => remove(att)}
              disabled={busyId === att.id}
              className="text-xs font-medium text-red-600 hover:underline"
            >
              Borrar
            </button>
          ) : null}
        </div>
      ))}
      {error ? <Alert type="error">{error}</Alert> : null}
      <label
        className={`w-full cursor-pointer rounded-lg border border-dashed border-slate-300 px-4 py-3 text-center text-sm font-medium text-slate-700 hover:bg-slate-50 ${
          uploading ? "pointer-events-none opacity-60" : ""
        }`}
      >
        {uploading ? "Subiendo…" : "📎 Adjuntar archivos"}
        <input
          ref={inputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => handleFiles(e.target.files)}
          disabled={uploading}
        />
      </label>
    </div>
  );
}
