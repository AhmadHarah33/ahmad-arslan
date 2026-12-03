"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";

export interface SignaturePadHandle {
  /** PNG data URL of the drawing, or null when nothing was drawn. */
  toDataUrl: () => string | null;
  clear: () => void;
}

// A finger/mouse/pen signature box. Draws black ink on a transparent canvas so
// the saved PNG sits cleanly on the white report. Exported at 2x the box size
// for a crisp print.
const SignaturePad = forwardRef<
  SignaturePadHandle,
  { onChange?: (empty: boolean) => void; clearLabel?: string; hint?: string }
>(function SignaturePad({ onChange, clearLabel = "Clear", hint = "Sign here" }, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [empty, setEmpty] = useState(true);

  const setup = useCallback(() => {
    const c = canvasRef.current;
    if (!c) return;
    const rect = c.getBoundingClientRect();
    const scale = 2;
    c.width = Math.max(1, Math.round(rect.width * scale));
    c.height = Math.max(1, Math.round(rect.height * scale));
    const ctx = c.getContext("2d")!;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = "#111827";
  }, []);

  useEffect(() => {
    setup();
  }, [setup]);

  function mark(isEmpty: boolean) {
    setEmpty(isEmpty);
    onChange?.(isEmpty);
  }

  function point(e: React.PointerEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function down(e: React.PointerEvent<HTMLCanvasElement>) {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = true;
    const p = point(e);
    last.current = p;
    const ctx = e.currentTarget.getContext("2d")!;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 1.1, 0, Math.PI * 2);
    ctx.fillStyle = "#111827";
    ctx.fill();
    if (empty) mark(false);
  }

  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current || !last.current) return;
    e.preventDefault();
    const p = point(e);
    const ctx = e.currentTarget.getContext("2d")!;
    ctx.beginPath();
    ctx.moveTo(last.current.x, last.current.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    last.current = p;
  }

  function up() {
    drawing.current = false;
    last.current = null;
  }

  function clear() {
    const c = canvasRef.current;
    if (!c) return;
    c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
    mark(true);
  }

  useImperativeHandle(ref, () => ({
    toDataUrl: () => (empty || !canvasRef.current ? null : canvasRef.current.toDataURL("image/png")),
    clear,
  }));

  return (
    <div className="relative">
      <canvas
        ref={canvasRef}
        aria-label={hint}
        className="block h-44 w-full touch-none rounded-xl border-[1.5px] border-dashed border-gray-400 bg-white"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onPointerLeave={up}
      />
      {empty && (
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-gray-400">
          {hint}
        </span>
      )}
      <button
        type="button"
        onClick={clear}
        className="absolute right-2 top-2 rounded-lg bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-700"
      >
        {clearLabel}
      </button>
    </div>
  );
});

export default SignaturePad;
