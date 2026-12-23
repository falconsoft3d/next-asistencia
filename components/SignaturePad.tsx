"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";

export interface SignaturePadHandle {
  clear: () => void;
  isEmpty: () => boolean;
  // PNG en base64 sin el prefijo data:, recortado al trazo
  toBase64: () => string;
}

// Lienzo para firmar con el dedo o el ratón
export const SignaturePad = forwardRef<SignaturePadHandle, { onChange?: (empty: boolean) => void }>(
  function SignaturePad({ onChange }, ref) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const drawing = useRef(false);
    const last = useRef<{ x: number; y: number } | null>(null);
    const bounds = useRef<{ minX: number; minY: number; maxX: number; maxY: number } | null>(null);
    const [empty, setEmpty] = useState(true);

    const setupCanvas = useCallback(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ratio = Math.max(window.devicePixelRatio || 1, 1);
      const rect = canvas.getBoundingClientRect();
      canvas.width = Math.round(rect.width * ratio);
      canvas.height = Math.round(rect.height * ratio);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.scale(ratio, ratio);
      ctx.lineWidth = 2.2;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = "#0f172a";
      bounds.current = null;
      setEmpty(true);
      onChange?.(true);
    }, [onChange]);

    useEffect(() => {
      setupCanvas();
    }, [setupCanvas]);

    function point(e: React.PointerEvent<HTMLCanvasElement>) {
      const rect = e.currentTarget.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    }

    function grow(p: { x: number; y: number }) {
      const b = bounds.current;
      bounds.current = b
        ? { minX: Math.min(b.minX, p.x), minY: Math.min(b.minY, p.y), maxX: Math.max(b.maxX, p.x), maxY: Math.max(b.maxY, p.y) }
        : { minX: p.x, minY: p.y, maxX: p.x, maxY: p.y };
    }

    function handleDown(e: React.PointerEvent<HTMLCanvasElement>) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      drawing.current = true;
      const p = point(e);
      last.current = p;
      const ctx = e.currentTarget.getContext("2d");
      if (!ctx) return;
      // Un toque sin mover deja un punto
      ctx.beginPath();
      ctx.arc(p.x, p.y, ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fillStyle = ctx.strokeStyle;
      ctx.fill();
      grow(p);
      if (empty) {
        setEmpty(false);
        onChange?.(false);
      }
    }

    function handleMove(e: React.PointerEvent<HTMLCanvasElement>) {
      if (!drawing.current || !last.current) return;
      e.preventDefault();
      const ctx = e.currentTarget.getContext("2d");
      if (!ctx) return;
      const p = point(e);
      ctx.beginPath();
      ctx.moveTo(last.current.x, last.current.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      last.current = p;
      grow(p);
    }

    function handleUp() {
      drawing.current = false;
      last.current = null;
    }

    useImperativeHandle(ref, () => ({
      clear: setupCanvas,
      isEmpty: () => empty,
      toBase64: () => {
        const canvas = canvasRef.current;
        const b = bounds.current;
        if (!canvas || !b) return "";
        const ratio = canvas.width / canvas.getBoundingClientRect().width;
        const pad = 8;
        const x = Math.max(0, Math.floor((b.minX - pad) * ratio));
        const y = Math.max(0, Math.floor((b.minY - pad) * ratio));
        const w = Math.min(canvas.width - x, Math.ceil((b.maxX - b.minX + pad * 2) * ratio));
        const h = Math.min(canvas.height - y, Math.ceil((b.maxY - b.minY + pad * 2) * ratio));
        const out = document.createElement("canvas");
        out.width = w;
        out.height = h;
        out.getContext("2d")?.drawImage(canvas, x, y, w, h, 0, 0, w, h);
        return out.toDataURL("image/png").split(",")[1];
      },
    }));

    return (
      <canvas
        ref={canvasRef}
        className="h-40 w-full touch-none rounded-lg border border-dashed border-slate-400 bg-white"
        onPointerDown={handleDown}
        onPointerMove={handleMove}
        onPointerUp={handleUp}
        onPointerCancel={handleUp}
        onPointerLeave={handleUp}
      />
    );
  }
);
