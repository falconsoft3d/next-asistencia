"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { MeetingAttachments } from "@/components/MeetingAttachments";
import { SignaturePad, type SignaturePadHandle } from "@/components/SignaturePad";
import { Alert, Button, Card, PageShell, Spinner, Subtitle, Title } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { formatMeetingDate } from "@/lib/meeting";
import { employeeAuth } from "@/lib/storage";
import type { Meeting } from "@/lib/types";

interface MeetingResponse {
  status: "ok";
  meeting: Meeting;
}

export default function ReunionPage() {
  const params = useParams<{ id: string }>();
  const token = employeeAuth.getToken();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [meeting, setMeeting] = useState<Meeting | null>(null);

  const padRef = useRef<SignaturePadHandle | null>(null);
  const [padEmpty, setPadEmpty] = useState(true);
  const [signing, setSigning] = useState(false);
  const [signError, setSignError] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState<"view" | "download" | null>(null);

  useEffect(() => {
    api
      .get<MeetingResponse>(`/api/asistencia/reuniones/${params.id}`, token)
      .then((res) => setMeeting(res.meeting))
      .catch((err) => setError(err instanceof ApiError ? err.message : "Error de conexión"))
      .finally(() => setLoading(false));
  }, [params.id, token]);

  async function handleSign() {
    const signature = padRef.current?.toBase64();
    if (!signature) return setSignError("Firma en el recuadro antes de enviar");
    setSigning(true);
    setSignError(null);
    try {
      const res = await api.post<MeetingResponse>(`/api/asistencia/reuniones/${params.id}/firmar`, { signature }, token);
      setMeeting(res.meeting);
    } catch (err) {
      setSignError(err instanceof ApiError ? err.message : "Error de conexión");
    } finally {
      setSigning(false);
    }
  }

  async function handlePdf(mode: "view" | "download") {
    if (!meeting) return;
    // En iOS window.open tras un await se bloquea: se abre la pestaña antes de pedir el PDF
    const tab = mode === "view" ? window.open("", "_blank") : null;
    setPdfBusy(mode);
    try {
      const blob = await api.blob(`/api/asistencia/reuniones/${meeting.id}/pdf`, token);
      const url = URL.createObjectURL(blob);
      if (mode === "view") {
        if (tab) tab.location.href = url;
        else window.location.href = url;
      } else {
        const a = document.createElement("a");
        a.href = url;
        a.download = `Acta - ${meeting.name}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      tab?.close();
      alert(err instanceof ApiError ? err.message : "No se pudo generar el PDF");
    } finally {
      setPdfBusy(null);
    }
  }

  if (loading) return <Spinner />;

  return (
    <PageShell>
      <Card className="flex max-w-xl flex-col gap-4">
        <Link href="/asistencia/reuniones" className="text-sm text-blue-600 hover:underline">
          ← Volver
        </Link>
        {error || !meeting ? (
          <Alert type="error">{error || "Reunión no encontrada"}</Alert>
        ) : (
          <>
            <div className="flex flex-col gap-1">
              <Title>{meeting.name}</Title>
              <Subtitle>{formatMeetingDate(meeting.date)}</Subtitle>
            </div>

            <div className="flex flex-col gap-1 text-sm text-slate-600">
              <p>
                <span className="font-medium">Organizador:</span> {meeting.organizer.name}
              </p>
              <p>
                <span className="font-medium">Invitados:</span>{" "}
                {meeting.attendees.map((a) => a.name).join(", ") || "—"}
              </p>
            </div>

            <div className="flex flex-col gap-1">
              <Subtitle>Acta</Subtitle>
              <div className="whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-800">
                {meeting.description || <span className="text-slate-400">Sin texto</span>}
              </div>
            </div>

            <MeetingAttachments meeting={meeting} token={token} onChange={setMeeting} />

            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" onClick={() => handlePdf("view")} disabled={pdfBusy !== null}>
                {pdfBusy === "view" ? "Generando…" : "Ver PDF"}
              </Button>
              <Button variant="secondary" onClick={() => handlePdf("download")} disabled={pdfBusy !== null}>
                {pdfBusy === "download" ? "Generando…" : "Descargar PDF"}
              </Button>
            </div>

            <div className="flex flex-col gap-2">
              <Subtitle>
                Firmas ({meeting.signed_count}/{meeting.participant_count})
              </Subtitle>
              {meeting.signatures?.map((sig) => (
                <div
                  key={sig.employee_id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 text-sm"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-800">{sig.name}</p>
                    <p className="text-xs text-slate-500">
                      {sig.role === "organizer" ? "Organizador" : "Invitado"}
                      {sig.signed ? ` · ${formatMeetingDate(sig.signed_date)}` : ""}
                    </p>
                  </div>
                  {sig.signed ? (
                    // eslint-disable-next-line @next/next/no-img-element -- firma en data URI
                    <img src={sig.image} alt={`Firma de ${sig.name}`} className="h-12 max-w-[40%] object-contain" />
                  ) : (
                    <span className="rounded-full bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-700">
                      Pendiente
                    </span>
                  )}
                </div>
              ))}
            </div>

            {!meeting.signed_by_me ? (
              <div className="flex flex-col gap-2 rounded-lg border border-slate-200 p-3">
                <Subtitle>Firma el acta</Subtitle>
                <SignaturePad ref={padRef} onChange={setPadEmpty} />
                {signError ? <Alert type="error">{signError}</Alert> : null}
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="secondary" onClick={() => padRef.current?.clear()} disabled={signing || padEmpty}>
                    Borrar
                  </Button>
                  <Button variant="success" onClick={handleSign} disabled={signing || padEmpty}>
                    {signing ? "Firmando…" : "Firmar acta"}
                  </Button>
                </div>
              </div>
            ) : (
              <Alert type="success">Ya has firmado esta acta.</Alert>
            )}
          </>
        )}
      </Card>
    </PageShell>
  );
}
