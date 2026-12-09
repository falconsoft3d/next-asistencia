"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Alert, Button, Card, PageShell, Spinner, Subtitle, Title, inputClass } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { toJpegBase64 } from "@/lib/photo";
import { albaranFlash, employeeAuth } from "@/lib/storage";
import type { Picking, PickingDocument, PickingIncident } from "@/lib/types";

interface PickingResponse {
  status: "ok";
  picking: Picking;
}

interface ReadPhotoResponse {
  status: "ok";
  picking: Picking;
  supplier_reference: string;
  lines: { id: number; quantity: number }[];
  /** Líneas del pedido encontradas en el albarán del proveedor (el resto queda a 0) */
  matched?: number;
  ai_error: string;
  /** Incidencia de compra creada si el albarán del proveedor supera lo pendiente */
  incident?: { name: string; lines: { name: string; quantity: number; uom: string }[] } | null;
}

interface IncidentResponse {
  status: "ok";
  incident: { id: number; name: string };
  incidents: PickingIncident[];
}

interface UpdateResponse {
  status: "ok";
  picking: Picking;
  backorder_name: string;
}

function fmtDate(value: string | false) {
  if (!value) return "—";
  const [year, month, day] = value.slice(0, 10).split("-");
  return `${day}/${month}/${year}`;
}

function fmtQty(value: number) {
  return value.toLocaleString("es-ES", { maximumFractionDigits: 3 });
}

function todayLocal() {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function fmtDateTime(value: string) {
  if (!value) return "—";
  return `${fmtDate(value)} ${value.slice(11, 16)}`;
}

function quantitiesOf(picking: Picking): Record<number, string> {
  return Object.fromEntries(picking.lines.map((l) => [l.id, String(l.quantity)]));
}

// El documento se pide con el token (un <img src> o <a href> directo no puede enviarlo)
function DocumentTile({
  pickingId,
  doc,
  token,
}: {
  pickingId: number;
  doc: PickingDocument;
  token: string | null;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const isImage = doc.mimetype.startsWith("image/");

  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;
    api
      .blob(`/api/asistencia/gestion/albaranes/${pickingId}/documentos/${doc.id}`, token)
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [pickingId, doc.id, token]);

  const extension = doc.name.includes(".") ? doc.name.split(".").pop()!.toUpperCase() : "DOC";

  return (
    <a
      href={url ?? undefined}
      target="_blank"
      rel="noopener noreferrer"
      title={doc.name}
      className="flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-slate-50 text-xs"
    >
      <div className="flex aspect-square items-center justify-center text-slate-400">
        {failed ? (
          "No disponible"
        ) : !url ? (
          "Cargando…"
        ) : isImage ? (
          // eslint-disable-next-line @next/next/no-img-element -- imagen privada cargada como blob
          <img src={url} alt={doc.name} className="h-full w-full object-cover" />
        ) : (
          <span className="rounded bg-slate-200 px-2 py-1 font-semibold text-slate-600">{extension}</span>
        )}
      </div>
      <div className="truncate border-t border-slate-200 bg-white px-2 py-1 text-slate-600">{doc.name}</div>
    </a>
  );
}

function DocumentList({
  pickingId,
  documents,
  token,
}: {
  pickingId: number;
  documents: PickingDocument[];
  token: string | null;
}) {
  if (!documents.length) return null;
  const groups = [
    { label: "Documentos del albarán", items: documents.filter((d) => d.source === "albaran") },
    { label: "Documentos del pedido de compra", items: documents.filter((d) => d.source === "pedido") },
  ].filter((g) => g.items.length);

  return (
    <div className="flex flex-col gap-3">
      {groups.map((group) => (
        <div key={group.label} className="flex flex-col gap-2">
          <p className="text-xs font-semibold uppercase text-slate-500">{group.label}</p>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {group.items.map((doc) => (
              <DocumentTile key={doc.id} pickingId={pickingId} doc={doc} token={token} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export default function AlbaranPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const token = employeeAuth.getToken();

  const [picking, setPicking] = useState<Picking | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [supplierRef, setSupplierRef] = useState("");
  const [scheduledDate, setScheduledDate] = useState("");
  const [quantities, setQuantities] = useState<Record<number, string>>({});
  const [collected, setCollected] = useState(false);
  const [busy, setBusy] = useState<"save" | "validate" | "ai" | "incident" | null>(null);
  const aiInput = useRef<HTMLInputElement>(null);
  const [confirming, setConfirming] = useState(false);
  const [incident, setIncident] = useState<ReadPhotoResponse["incident"]>(null);
  // «Crear incidencia» (albaranes hechos): null = formulario cerrado
  const [incidentText, setIncidentText] = useState<string | null>(null);
  // Botón inteligente «Incidencias»: despliega la lista
  const [showIncidents, setShowIncidents] = useState(false);

  function load(next: Picking) {
    setPicking(next);
    setSupplierRef(next.supplier_reference);
    setScheduledDate(next.scheduled_date ? next.scheduled_date.slice(0, 10) : "");
    setQuantities(quantitiesOf(next));
    setCollected(!!next.collected);
  }

  useEffect(() => {
    api
      .get<PickingResponse>(`/api/asistencia/gestion/albaranes/${params.id}`, token)
      .then((res) => {
        load(res.picking);
        // Aviso de «Ampliar pedido» desde la lista
        const flash = albaranFlash.take();
        if (flash) setMessage(flash);
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : "Error de conexión"))
      .finally(() => setLoading(false));
  }, [params.id, token]);

  // Las devoluciones (OUT) no se validan desde la app: se marcan como «Recogido»
  const isReturn = picking?.type === "outgoing";
  const showCollected = isReturn && picking?.collected !== null;

  async function send(validate: boolean) {
    if (!picking) return;
    setError(null);
    setMessage(null);
    setConfirming(false);
    setBusy(validate ? "validate" : "save");
    try {
      const res = await api.post<UpdateResponse>(
        `/api/asistencia/gestion/albaranes/${picking.id}${validate ? "/validar" : ""}`,
        {
          supplier_reference: supplierRef,
          scheduled_date: scheduledDate,
          lines: picking.lines.map((l) => ({ id: l.id, quantity: Number(quantities[l.id] || 0) })),
          ...(isReturn ? { collected } : {}),
        },
        token
      );
      load(res.picking);
      if (!validate) setMessage("Cambios guardados");
      else if (res.backorder_name)
        setMessage(`Validado como entrega parcial. Lo pendiente queda en ${res.backorder_name}.`);
      else setMessage("Albarán validado.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Error de conexión");
    } finally {
      setBusy(null);
    }
  }

  // «Cargar con IA»: la foto queda en el chatter y la IA rellena la referencia y las cantidades.
  // No se guarda nada más: el encargado revisa y pulsa Guardar.
  async function readWithAi(file: File) {
    if (!picking) return;
    setError(null);
    setMessage(null);
    setIncident(null);
    setBusy("ai");
    try {
      let photo: string;
      try {
        photo = await toJpegBase64(file);
      } catch {
        throw new ApiError("No se pudo leer la imagen");
      }
      const res = await api.post<ReadPhotoResponse>(
        `/api/asistencia/gestion/albaranes/${picking.id}/leer-foto`,
        { photo },
        token
      );
      // Solo se actualiza el contador de fotos: recargar borraría cantidades sin guardar
      setPicking((prev) =>
        prev ? { ...prev, photo_count: res.picking.photo_count, documents: res.picking.documents } : prev
      );
      if (res.incident) setIncident(res.incident);
      if (res.ai_error && !res.lines.length) {
        setError(`La foto se ha adjuntado, pero no se pudo leer con IA: ${res.ai_error}`);
        return;
      }
      if (res.ai_error) setError(res.ai_error);
      if (res.supplier_reference) setSupplierRef(res.supplier_reference);
      if (res.lines.length) {
        setQuantities((prev) => {
          const next = { ...prev };
          for (const l of res.lines) next[l.id] = String(l.quantity);
          return next;
        });
      }
      const matched = res.matched ?? 0;
      const zeroed = res.lines.length - matched;
      const read = [
        res.supplier_reference ? `la referencia ${res.supplier_reference}` : null,
        res.lines.length
          ? `${matched} ${matched === 1 ? "línea encontrada" : "líneas encontradas"} en el albarán` +
            (zeroed > 0 ? ` y ${zeroed} a 0 por no venir en él` : "")
          : null,
      ].filter(Boolean);
      setMessage(
        read.length
          ? `Foto adjuntada. La IA ha rellenado ${read.join(", ")}: revísalo y pulsa Guardar.`
          : "Foto adjuntada. La IA no ha encontrado datos del albarán en la foto."
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Error de conexión");
    } finally {
      setBusy(null);
    }
  }

  async function createIncident() {
    if (!picking || incidentText === null) return;
    const description = incidentText.trim();
    if (!description) {
      setError("Indica la descripción de la incidencia");
      return;
    }
    setError(null);
    setMessage(null);
    setBusy("incident");
    try {
      const res = await api.post<IncidentResponse>(
        `/api/asistencia/gestion/albaranes/${picking.id}/incidencia`,
        { description },
        token
      );
      setIncidentText(null);
      setPicking((prev) => (prev ? { ...prev, incidents: res.incidents } : prev));
      setShowIncidents(true);
      setMessage(`Incidencia ${res.incident.name} creada.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Error de conexión");
    } finally {
      setBusy(null);
    }
  }

  if (loading) return <Spinner />;

  const partial = !!picking && picking.lines.some((l) => Number(quantities[l.id] || 0) < l.demand);
  const missing = [
    supplierRef.trim() ? null : "la referencia del proveedor",
    picking && picking.photo_count > 0 ? null : "una foto o documento",
  ].filter(Boolean);

  return (
    <PageShell>
      <Card className="max-w-2xl flex flex-col gap-4">
        {picking ? (
          <>
            <div className="flex flex-col items-center gap-2">
              <Title>{picking.name}</Title>
              <Subtitle>{picking.project_name}</Subtitle>
              <span className="flex gap-1">
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                    picking.type === "incoming" ? "bg-blue-100 text-blue-800" : "bg-purple-100 text-purple-800"
                  }`}
                >
                  {picking.type_label}
                </span>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                  {picking.state_label}
                </span>
              </span>
              {picking.incidents?.length ? (
                <button
                  type="button"
                  aria-expanded={showIncidents}
                  onClick={() => setShowIncidents((v) => !v)}
                  className="mt-1 inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-sm font-semibold text-amber-900 hover:bg-amber-100"
                >
                  <span aria-hidden>⚠</span>
                  {picking.incidents.length} {picking.incidents.length === 1 ? "Incidencia" : "Incidencias"}
                  <span aria-hidden className="text-xs">{showIncidents ? "▲" : "▼"}</span>
                </button>
              ) : null}
            </div>

            {showIncidents && picking.incidents?.length ? (
              <ul className="flex flex-col gap-2">
                {picking.incidents.map((inc) => (
                  <li key={inc.id} className="rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-sm">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                      <span className="font-semibold text-amber-900">{inc.name}</span>
                      <span className="text-xs text-slate-500">
                        {fmtDateTime(inc.date)}
                        {inc.user_name ? ` · ${inc.user_name}` : ""}
                      </span>
                    </div>
                    {inc.partner_name ? <p className="text-xs text-slate-500">{inc.partner_name}</p> : null}
                    <p className="mt-1 whitespace-pre-line text-slate-800">{inc.description}</p>
                  </li>
                ))}
              </ul>
            ) : null}

            <dl className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2 text-sm">
              <dt className="text-slate-500">Proveedor</dt>
              <dd className="text-slate-800">{picking.partner_name || "—"}</dd>
              <dt className="text-slate-500">Pedido de compra</dt>
              <dd className="text-slate-800">{picking.purchase_name || "—"}</dd>
              <dt className="text-slate-500">Fecha prevista</dt>
              <dd className="text-slate-800">
                {picking.editable ? (
                  <div className="flex gap-2">
                    <input
                      type="date"
                      className={inputClass}
                      aria-label="Fecha prevista"
                      value={scheduledDate}
                      onChange={(e) => setScheduledDate(e.target.value)}
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      className="w-auto! py-2!"
                      onClick={() => setScheduledDate(todayLocal())}
                    >
                      Hoy
                    </Button>
                  </div>
                ) : (
                  fmtDate(picking.scheduled_date)
                )}
              </dd>
              <dt className="text-slate-500">Documentos adjuntos</dt>
              <dd className="text-slate-800">{picking.photo_count}</dd>
              <dt className="text-slate-500">Ref. proveedor</dt>
              <dd className="text-slate-800">
                {picking.editable ? (
                  <input
                    className={inputClass}
                    aria-label="Referencia del proveedor"
                    placeholder="Referencia del proveedor"
                    value={supplierRef}
                    onChange={(e) => setSupplierRef(e.target.value)}
                  />
                ) : (
                  picking.supplier_reference || "—"
                )}
              </dd>
              {showCollected ? (
                <>
                  <dt className="text-slate-500">Recogido</dt>
                  <dd className="text-slate-800">
                    {picking.editable ? (
                      <label className="inline-flex cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          className="h-5 w-5 accent-blue-600"
                          checked={collected}
                          onChange={(e) => setCollected(e.target.checked)}
                        />
                        <span>{collected ? "Sí" : "No"}</span>
                      </label>
                    ) : picking.collected ? (
                      "Sí"
                    ) : (
                      "No"
                    )}
                  </dd>
                </>
              ) : null}
            </dl>

            <DocumentList pickingId={picking.id} documents={picking.documents ?? []} token={token} />

            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs uppercase text-slate-500">
                  <th className="py-1 pr-2">Descripción</th>
                  <th className="w-28 py-1 text-right">Cant.</th>
                </tr>
              </thead>
              <tbody>
                {picking.lines.map((line) => {
                  // Por encima de lo pedido: se puede recibir, pero se marca en rojo
                  const over = Number(quantities[line.id] || 0) - line.demand;
                  const isOver = over > 1e-9;
                  return (
                    <tr key={line.id} className={`border-b border-slate-100 align-top ${isOver ? "bg-red-50/60" : ""}`}>
                      <td className="whitespace-pre-line py-2 pr-2">{line.name}</td>
                      <td className="py-2 text-right">
                        {picking.editable ? (
                          <>
                            <input
                              type="number"
                              min="0"
                              step="any"
                              inputMode="decimal"
                              className={`${inputClass} text-right ${
                                isOver ? "border-red-500! bg-red-50! font-semibold text-red-700!" : ""
                              }`}
                              aria-label="Cantidad"
                              aria-invalid={isOver}
                              value={quantities[line.id] ?? ""}
                              onChange={(e) => setQuantities((prev) => ({ ...prev, [line.id]: e.target.value }))}
                            />
                            <span
                              className={`mt-0.5 block whitespace-nowrap text-xs ${
                                isOver ? "font-semibold text-red-600" : "text-slate-500"
                              }`}
                            >
                              de {fmtQty(line.demand)} {line.uom}
                              {isOver ? ` (+${fmtQty(over)})` : ""}
                            </span>
                          </>
                        ) : (
                          <span className={`whitespace-nowrap ${line.quantity > line.demand ? "font-semibold text-red-600" : ""}`}>
                            {fmtQty(line.quantity)} {line.uom}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {picking.lines.length === 0 ? (
                  <tr>
                    <td colSpan={2} className="py-2 text-center text-slate-400">
                      Sin líneas
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </>
        ) : null}

        {incident ? (
          <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <p className="font-semibold">Incidencia de compra {incident.name}</p>
            <p className="mt-0.5">
              El albarán del proveedor trae material por encima de lo pendiente o que no está en el pedido.
              Se han puesto las cantidades del proveedor (en rojo lo que supera lo pedido) y queda registrado en la incidencia:
            </p>
            <ul className="mt-1 list-disc pl-5">
              {incident.lines.map((l) => (
                <li key={l.name}>
                  {l.name}: +{fmtQty(l.quantity)} {l.uom}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {message ? <Alert type="success">{message}</Alert> : null}
        {error ? <Alert type="error">{error}</Alert> : null}

        {picking?.editable ? (
          confirming ? (
            <>
              <Alert type="info">
                {partial
                  ? "Se validará como entrega parcial y lo pendiente pasará a un albarán nuevo. No se puede deshacer."
                  : "Se validará como entrega total. No se puede deshacer."}
              </Alert>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="secondary" onClick={() => setConfirming(false)}>
                  Cancelar
                </Button>
                <Button variant="success" onClick={() => send(true)}>
                  Confirmar
                </Button>
              </div>
            </>
          ) : isReturn ? (
            <Button disabled={busy !== null} onClick={() => send(false)}>
              {busy === "save" ? "Guardando…" : "Guardar"}
            </Button>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <Button disabled={busy !== null} onClick={() => send(false)}>
                {busy === "save" ? "Guardando…" : "Guardar"}
              </Button>
              <Button
                variant="success"
                disabled={busy !== null || missing.length > 0}
                onClick={() => setConfirming(true)}
              >
                {busy === "validate" ? "Validando…" : "Validar"}
              </Button>
              {missing.length > 0 ? (
                <p className="col-span-2 text-center text-xs text-slate-500">
                  Para validar falta {missing.join(" y ")}.
                </p>
              ) : null}
            </div>
          )
        ) : null}

        {picking ? (
          <>
            {picking.editable ? (
              <>
                <input
                  ref={aiInput}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) readWithAi(file);
                  }}
                />
                <Button
                  className="bg-violet-600! hover:bg-violet-700! disabled:bg-violet-300!"
                  disabled={busy !== null}
                  onClick={() => aiInput.current?.click()}
                >
                  {busy === "ai" ? "Leyendo con IA…" : "Cargar con IA"}
                </Button>
              </>
            ) : null}
          </>
        ) : null}

        {picking?.state === "done" ? (
          incidentText === null ? (
            <Button
              className="bg-amber-500! hover:bg-amber-600! disabled:bg-amber-300!"
              disabled={busy !== null}
              onClick={() => {
                setMessage(null);
                setIncidentText("");
              }}
            >
              Crear incidencia
            </Button>
          ) : (
            <div className="flex flex-col gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3">
              <p className="text-sm font-semibold text-amber-900">
                Nueva incidencia{picking.partner_name ? ` · ${picking.partner_name}` : ""}
              </p>
              <textarea
                className={`${inputClass} bg-white`}
                rows={4}
                aria-label="Descripción de la incidencia"
                placeholder="Describe la incidencia..."
                value={incidentText}
                onChange={(e) => setIncidentText(e.target.value)}
                autoFocus
              />
              <div className="grid grid-cols-2 gap-2">
                <Button variant="secondary" disabled={busy !== null} onClick={() => setIncidentText(null)}>
                  Cancelar
                </Button>
                <Button
                  className="bg-amber-500! hover:bg-amber-600! disabled:bg-amber-300!"
                  disabled={busy !== null || !incidentText.trim()}
                  onClick={createIncident}
                >
                  {busy === "incident" ? "Creando…" : "Crear"}
                </Button>
              </div>
            </div>
          )
        ) : null}

        <Button variant="secondary" onClick={() => router.push("/asistencia/gestion/albaranes")}>
          Volver
        </Button>
      </Card>
    </PageShell>
  );
}
