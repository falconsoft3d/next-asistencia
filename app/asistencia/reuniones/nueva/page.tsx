"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Alert, Button, Card, Field, PageShell, Spinner, Title, inputClass } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { MEETING_ATTACHMENT_MAX_BYTES, formatSize, oversizedFile, uploadMeetingFiles } from "@/lib/meeting";
import { employeeAuth } from "@/lib/storage";
import type { Meeting, MeetingEmployee } from "@/lib/types";

interface EmployeesResponse {
  status: "ok";
  employees: MeetingEmployee[];
}

function normalize(text: string) {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

// Hora local actual en el formato de <input type="datetime-local">
function nowLocal() {
  const now = new Date();
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  return now.toISOString().slice(0, 16);
}

export default function NuevaReunionPage() {
  const router = useRouter();
  const token = employeeAuth.getToken();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [employees, setEmployees] = useState<MeetingEmployee[]>([]);

  const [name, setName] = useState("");
  const [date, setDate] = useState(nowLocal());
  const [description, setDescription] = useState("");
  const [selected, setSelected] = useState<MeetingEmployee[]>([]);
  const [query, setQuery] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [files, setFiles] = useState<File[]>([]);

  useEffect(() => {
    api
      .get<EmployeesResponse>("/api/asistencia/reuniones/empleados", token)
      .then((res) => setEmployees(res.employees))
      .catch((err) => setError(err instanceof ApiError ? err.message : "Error de conexión"))
      .finally(() => setLoading(false));
  }, [token]);

  const matches = useMemo(() => {
    const q = normalize(query.trim());
    if (!q) return [];
    const chosen = new Set(selected.map((e) => e.id));
    return employees.filter((e) => !chosen.has(e.id) && normalize(e.name).includes(q)).slice(0, 8);
  }, [employees, query, selected]);

  function add(employee: MeetingEmployee) {
    setSelected((prev) => [...prev, employee]);
    setQuery("");
  }

  function remove(id: number) {
    setSelected((prev) => prev.filter((e) => e.id !== id));
  }

  async function handleCreate() {
    if (!name.trim()) return setError("Indica el título de la reunión");
    if (!date) return setError("Indica la fecha de la reunión");
    if (selected.length === 0) return setError("Invita al menos a un empleado");
    const big = oversizedFile(files);
    if (big) return setError(`«${big.name}» supera el máximo de ${MEETING_ATTACHMENT_MAX_BYTES / (1024 * 1024)} MB`);
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.post<{ status: "ok"; meeting: Meeting }>(
        "/api/asistencia/reuniones",
        { name: name.trim(), date, description, attendee_ids: selected.map((e) => e.id) },
        token
      );
      if (files.length > 0) {
        try {
          await uploadMeetingFiles(res.meeting.id, files, token);
        } catch (err) {
          // La reunión ya existe: se avisa y se pueden volver a adjuntar desde su ficha
          alert(`La reunión se ha creado, pero no se pudieron subir los adjuntos: ${
            err instanceof ApiError ? err.message : "error de conexión"
          }`);
        }
      }
      router.replace(`/asistencia/reuniones/${res.meeting.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Error de conexión");
      setSubmitting(false);
    }
  }

  if (loading) return <Spinner />;

  return (
    <PageShell>
      <Card className="flex flex-col gap-4">
        <Link href="/asistencia/reuniones" className="text-sm text-blue-600 hover:underline">
          ← Volver
        </Link>
        <Title>Crear reunión</Title>

        <Field label="Título">
          <input className={inputClass} value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />
        </Field>

        <Field label="Fecha">
          <input type="datetime-local" className={inputClass} value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>

        <div className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-slate-700">Invitados</span>
          {selected.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              {selected.map((e) => (
                <span
                  key={e.id}
                  className="flex items-center gap-1 rounded-full bg-blue-50 py-1 pl-3 pr-1 text-xs font-medium text-blue-700"
                >
                  {e.name}
                  <button
                    type="button"
                    onClick={() => remove(e.id)}
                    aria-label={`Quitar a ${e.name}`}
                    className="flex h-5 w-5 items-center justify-center rounded-full hover:bg-blue-100"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          ) : null}
          <div className="relative">
            <input
              className={inputClass}
              placeholder="Buscar empleado…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {matches.length > 0 ? (
              <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-slate-200 bg-white shadow-lg">
                {matches.map((e) => (
                  <li key={e.id}>
                    <button
                      type="button"
                      onClick={() => add(e)}
                      className="flex w-full flex-col px-3 py-2 text-left hover:bg-slate-50"
                    >
                      <span className="text-sm text-slate-800">{e.name}</span>
                      {e.job || e.company ? (
                        <span className="text-xs text-slate-500">{[e.job, e.company].filter(Boolean).join(" · ")}</span>
                      ) : null}
                    </button>
                  </li>
                ))}
              </ul>
            ) : query.trim() ? (
              <p className="mt-1 text-xs text-slate-400">Sin resultados</p>
            ) : null}
          </div>
        </div>

        <Field label="Texto del acta">
          <textarea
            className={`${inputClass} min-h-40`}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Temas tratados, acuerdos, responsables…"
          />
        </Field>

        <div className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-slate-700">Adjuntos (opcional)</span>
          {files.map((file, index) => (
            <div key={`${file.name}-${index}`} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2">
              <span className="min-w-0 truncate text-slate-800">{file.name}</span>
              <span className="flex shrink-0 items-center gap-2 text-xs text-slate-500">
                {formatSize(file.size)}
                <button
                  type="button"
                  onClick={() => setFiles((prev) => prev.filter((_, i) => i !== index))}
                  aria-label={`Quitar ${file.name}`}
                  className="flex h-5 w-5 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"
                >
                  ×
                </button>
              </span>
            </div>
          ))}
          <label className="w-full cursor-pointer rounded-lg border border-dashed border-slate-300 px-4 py-3 text-center font-medium text-slate-700 hover:bg-slate-50">
            📎 Adjuntar archivos
            <input
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                const picked = Array.from(e.target.files || []);
                e.target.value = "";
                setFiles((prev) => [...prev, ...picked]);
              }}
            />
          </label>
        </div>

        {error ? <Alert type="error">{error}</Alert> : null}

        <Button onClick={handleCreate} disabled={submitting}>
          {submitting ? (files.length ? "Creando y subiendo adjuntos…" : "Creando…") : "Crear reunión"}
        </Button>
      </Card>
    </PageShell>
  );
}
