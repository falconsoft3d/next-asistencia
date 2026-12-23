"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Alert, Card, PageShell, Spinner, Subtitle, Title } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { formatMeetingDate } from "@/lib/meeting";
import { employeeAuth } from "@/lib/storage";
import type { Meeting } from "@/lib/types";

interface MeetingsResponse {
  status: "ok";
  meetings: Meeting[];
}

function StatusBadge({ meeting }: { meeting: Meeting }) {
  if (meeting.state === "signed") {
    return <span className="rounded-full bg-green-100 px-2 py-1 text-xs font-semibold text-green-700">Firmada</span>;
  }
  if (!meeting.signed_by_me) {
    return <span className="rounded-full bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-700">Falta tu firma</span>;
  }
  return (
    <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-600">
      {meeting.signed_count}/{meeting.participant_count} firmas
    </span>
  );
}

export default function ReunionesPage() {
  const token = employeeAuth.getToken();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [meetings, setMeetings] = useState<Meeting[]>([]);

  useEffect(() => {
    api
      .get<MeetingsResponse>("/api/asistencia/reuniones", token)
      .then((res) => setMeetings(res.meetings))
      .catch((err) => setError(err instanceof ApiError ? err.message : "Error de conexión"))
      .finally(() => setLoading(false));
  }, [token]);

  if (loading) return <Spinner />;

  return (
    <PageShell>
      <Card className="flex flex-col gap-4">
        <Link href="/asistencia" className="text-sm text-blue-600 hover:underline">
          ← Volver
        </Link>
        <Title>Reuniones</Title>

        <Link
          href="/asistencia/reuniones/nueva"
          className="w-full rounded-lg bg-blue-600 px-4 py-3 text-center text-sm font-semibold text-white hover:bg-blue-700"
        >
          Crear reunión
        </Link>

        {error ? <Alert type="error">{error}</Alert> : null}

        <div className="flex flex-col gap-2">
          <Subtitle>Mis reuniones</Subtitle>
          {!error && meetings.length === 0 ? (
            <p className="text-center text-sm text-slate-400">Todavía no tienes reuniones.</p>
          ) : null}
          {meetings.map((meeting) => (
            <Link
              key={meeting.id}
              href={`/asistencia/reuniones/${meeting.id}`}
              className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 text-sm hover:bg-slate-50"
            >
              <div className="min-w-0">
                <p className="truncate font-medium text-slate-800">{meeting.name}</p>
                <p className="text-xs text-slate-500">
                  {formatMeetingDate(meeting.date)} ·{" "}
                  {meeting.is_organizer ? "Organizas tú" : `Organiza ${meeting.organizer.name}`}
                </p>
              </div>
              <StatusBadge meeting={meeting} />
            </Link>
          ))}
        </div>
      </Card>
    </PageShell>
  );
}
