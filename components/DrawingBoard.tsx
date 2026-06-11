"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { getSupabase } from "@/lib/supabase";

const ROOM = "lobby";
const CANVAS_W = 1600;
const CANVAS_H = 1000;

const PALETTE = [
  "#1f2937",
  "#ef4444",
  "#f97316",
  "#facc15",
  "#22c55e",
  "#0ea5e9",
  "#8b5cf6",
  "#ec4899",
];

const USER_COLORS = [
  "#f43f5e",
  "#f97316",
  "#eab308",
  "#22c55e",
  "#14b8a6",
  "#3b82f6",
  "#8b5cf6",
  "#d946ef",
];

const ADJECTIVES = [
  "Swift",
  "Dreamy",
  "Bold",
  "Cosmic",
  "Gentle",
  "Electric",
  "Golden",
  "Wild",
  "Quiet",
  "Neon",
];

const ARTISTS = [
  "Monet",
  "Picasso",
  "Frida",
  "Hokusai",
  "Matisse",
  "Dalí",
  "Banksy",
  "Vermeer",
  "Kusama",
  "Basquiat",
];

type Point = [number, number];

interface StrokeData {
  points: Point[];
  color: string;
  size: number;
  erase: boolean;
}

interface CursorState {
  x: number;
  y: number;
  name: string;
  color: string;
  ts: number;
}

interface Peer {
  id: string;
  name: string;
  color: string;
}

function randomIdentity() {
  const id = Math.random().toString(36).slice(2, 10);
  const name = `${ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)]} ${
    ARTISTS[Math.floor(Math.random() * ARTISTS.length)]
  }`;
  const color = USER_COLORS[Math.floor(Math.random() * USER_COLORS.length)];
  return { id, name, color };
}

function drawStroke(ctx: CanvasRenderingContext2D, stroke: StrokeData) {
  const { points, color, size, erase } = stroke;
  if (points.length === 0) return;
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = size;
  ctx.globalCompositeOperation = erase ? "destination-out" : "source-over";
  if (points.length === 1) {
    ctx.beginPath();
    ctx.arc(points[0][0], points[0][1], size / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length - 1; i++) {
    const midX = (points[i][0] + points[i + 1][0]) / 2;
    const midY = (points[i][1] + points[i + 1][1]) / 2;
    ctx.quadraticCurveTo(points[i][0], points[i][1], midX, midY);
  }
  const last = points[points.length - 1];
  ctx.lineTo(last[0], last[1]);
  ctx.stroke();
  ctx.restore();
}

export default function DrawingBoard() {
  const me = useMemo(randomIdentity, []);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const channelRef = useRef<RealtimeChannel | null>(null);

  const [color, setColor] = useState(PALETTE[5]);
  const [size, setSize] = useState(6);
  const [tool, setTool] = useState<"brush" | "eraser">("brush");
  const [peers, setPeers] = useState<Peer[]>([]);
  const [cursors, setCursors] = useState<Record<string, CursorState>>({});
  const [status, setStatus] = useState<"connecting" | "live" | "offline">(
    "connecting"
  );

  const colorRef = useRef(color);
  const sizeRef = useRef(size);
  const toolRef = useRef(tool);
  colorRef.current = color;
  sizeRef.current = size;
  toolRef.current = tool;

  const drawingRef = useRef(false);
  const strokePointsRef = useRef<Point[]>([]);
  const pendingRef = useRef<Point[]>([]);
  const lastFlushRef = useRef(0);
  const lastCursorRef = useRef(0);

  const getCtx = useCallback(() => {
    return canvasRef.current?.getContext("2d") ?? null;
  }, []);

  const toCanvasPoint = useCallback((e: React.PointerEvent): Point => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * CANVAS_W;
    const y = ((e.clientY - rect.top) / rect.height) * CANVAS_H;
    return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
  }, []);

  // Connect to the realtime room: presence, live strokes, cursors.
  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) {
      setStatus("offline");
      return;
    }

    let cancelled = false;

    // Replay every saved stroke so newcomers see the current artwork.
    supabase
      .from("strokes")
      .select("data")
      .eq("room", ROOM)
      .order("id", { ascending: true })
      .then(({ data, error }) => {
        if (cancelled || error || !data) return;
        const ctx = getCtx();
        if (!ctx) return;
        for (const row of data) {
          drawStroke(ctx, row.data as StrokeData);
        }
      });

    const channel = supabase.channel(`room:${ROOM}`, {
      config: {
        broadcast: { self: false },
        presence: { key: me.id },
      },
    });

    channel
      .on("broadcast", { event: "draw" }, ({ payload }) => {
        const ctx = getCtx();
        if (ctx) drawStroke(ctx, payload as StrokeData);
      })
      .on("broadcast", { event: "clear" }, () => {
        getCtx()?.clearRect(0, 0, CANVAS_W, CANVAS_H);
      })
      .on("broadcast", { event: "cursor" }, ({ payload }) => {
        const c = payload as CursorState & { id: string };
        setCursors((prev) => ({
          ...prev,
          [c.id]: { x: c.x, y: c.y, name: c.name, color: c.color, ts: Date.now() },
        }));
      })
      .on("presence", { event: "sync" }, () => {
        const state = channel.presenceState<Peer>();
        const list: Peer[] = [];
        for (const key of Object.keys(state)) {
          const meta = state[key][0];
          if (meta) list.push({ id: key, name: meta.name, color: meta.color });
        }
        setPeers(list);
        setCursors((prev) => {
          const next: Record<string, CursorState> = {};
          for (const p of list) {
            if (prev[p.id]) next[p.id] = prev[p.id];
          }
          return next;
        });
      })
      .subscribe(async (s) => {
        if (s === "SUBSCRIBED") {
          setStatus("live");
          await channel.track({ id: me.id, name: me.name, color: me.color });
        } else if (s === "CHANNEL_ERROR" || s === "TIMED_OUT") {
          setStatus("connecting");
        }
      });

    channelRef.current = channel;

    // Drop cursors that have gone stale.
    const reaper = setInterval(() => {
      const now = Date.now();
      setCursors((prev) => {
        const next: Record<string, CursorState> = {};
        let changed = false;
        for (const [id, c] of Object.entries(prev)) {
          if (now - c.ts < 5000) next[id] = c;
          else changed = true;
        }
        return changed ? next : prev;
      });
    }, 2000);

    return () => {
      cancelled = true;
      clearInterval(reaper);
      channelRef.current = null;
      supabase.removeChannel(channel);
    };
  }, [getCtx, me]);

  const flushSegment = useCallback(
    (force = false) => {
      const now = Date.now();
      if (!force && now - lastFlushRef.current < 40) return;
      const pending = pendingRef.current;
      if (pending.length < (force ? 1 : 2)) return;
      lastFlushRef.current = now;
      // Keep the last point so the next segment connects seamlessly.
      const points = pending.slice();
      pendingRef.current = [points[points.length - 1]];
      channelRef.current?.send({
        type: "broadcast",
        event: "draw",
        payload: {
          points,
          color: colorRef.current,
          size: sizeRef.current,
          erase: toolRef.current === "eraser",
        } satisfies StrokeData,
      });
    },
    []
  );

  const broadcastCursor = useCallback(
    (p: Point) => {
      const now = Date.now();
      if (now - lastCursorRef.current < 50) return;
      lastCursorRef.current = now;
      channelRef.current?.send({
        type: "broadcast",
        event: "cursor",
        payload: { id: me.id, x: p[0], y: p[1], name: me.name, color: me.color },
      });
    },
    [me]
  );

  const handlePointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      e.currentTarget.setPointerCapture(e.pointerId);
      const p = toCanvasPoint(e);
      drawingRef.current = true;
      strokePointsRef.current = [p];
      pendingRef.current = [p];
      const ctx = getCtx();
      if (ctx) {
        drawStroke(ctx, {
          points: [p],
          color: colorRef.current,
          size: sizeRef.current,
          erase: toolRef.current === "eraser",
        });
      }
    },
    [getCtx, toCanvasPoint]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent) => {
      const p = toCanvasPoint(e);
      broadcastCursor(p);
      if (!drawingRef.current) return;
      const prev =
        strokePointsRef.current[strokePointsRef.current.length - 1];
      strokePointsRef.current.push(p);
      pendingRef.current.push(p);
      const ctx = getCtx();
      if (ctx && prev) {
        drawStroke(ctx, {
          points: [prev, p],
          color: colorRef.current,
          size: sizeRef.current,
          erase: toolRef.current === "eraser",
        });
      }
      flushSegment();
    },
    [broadcastCursor, flushSegment, getCtx, toCanvasPoint]
  );

  const endStroke = useCallback(() => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    flushSegment(true);
    const stroke: StrokeData = {
      points: strokePointsRef.current,
      color: colorRef.current,
      size: sizeRef.current,
      erase: toolRef.current === "eraser",
    };
    strokePointsRef.current = [];
    pendingRef.current = [];
    const supabase = getSupabase();
    if (supabase && stroke.points.length > 0) {
      supabase
        .from("strokes")
        .insert({ room: ROOM, data: stroke })
        .then(({ error }) => {
          if (error) console.warn("Failed to save stroke:", error.message);
        });
    }
  }, [flushSegment]);

  const handleClear = useCallback(async () => {
    if (!window.confirm("Clear the canvas for everyone?")) return;
    getCtx()?.clearRect(0, 0, CANVAS_W, CANVAS_H);
    channelRef.current?.send({ type: "broadcast", event: "clear", payload: {} });
    const supabase = getSupabase();
    if (supabase) {
      await supabase.from("strokes").delete().eq("room", ROOM);
    }
  }, [getCtx]);

  const activeCount = Math.max(peers.length, 1);

  return (
    <main className="board">
      <div className="bg-glow bg-glow-1" />
      <div className="bg-glow bg-glow-2" />

      <header className="topbar">
        <div className="brand">
          <span className="brand-icon">✦</span>
          <h1>
            Draw <em>Together</em>
          </h1>
        </div>

        <div className="presence">
          <div className="avatars">
            {peers.slice(0, 5).map((p) => (
              <span
                key={p.id}
                className="avatar"
                style={{ background: p.color }}
                title={p.id === me.id ? `${p.name} (you)` : p.name}
              >
                {p.name.charAt(0)}
              </span>
            ))}
            {peers.length > 5 && (
              <span className="avatar avatar-more">+{peers.length - 5}</span>
            )}
          </div>
          <div className={`live-pill ${status}`}>
            <span className="live-dot" />
            {status === "live" && (
              <span>
                {activeCount} {activeCount === 1 ? "person" : "people"} drawing
              </span>
            )}
            {status === "connecting" && <span>connecting…</span>}
            {status === "offline" && <span>offline — solo mode</span>}
          </div>
        </div>
      </header>

      <div className="canvas-wrap">
        <div className="canvas-frame">
          <canvas
            ref={canvasRef}
            width={CANVAS_W}
            height={CANVAS_H}
            className={tool === "eraser" ? "erasing" : ""}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={endStroke}
            onPointerLeave={endStroke}
            onPointerCancel={endStroke}
          />
          {Object.entries(cursors)
            .filter(([id]) => id !== me.id)
            .map(([id, c]) => (
              <div
                key={id}
                className="cursor"
                style={{
                  left: `${(c.x / CANVAS_W) * 100}%`,
                  top: `${(c.y / CANVAS_H) * 100}%`,
                }}
              >
                <svg width="18" height="18" viewBox="0 0 24 24">
                  <path
                    d="M3 2l7 19 2.5-8.5L21 10z"
                    fill={c.color}
                    stroke="#fff"
                    strokeWidth="1.5"
                  />
                </svg>
                <span className="cursor-name" style={{ background: c.color }}>
                  {c.name}
                </span>
              </div>
            ))}
        </div>
      </div>

      <footer className="toolbar">
        <div className="swatches">
          {PALETTE.map((c) => (
            <button
              key={c}
              className={`swatch ${color === c && tool === "brush" ? "active" : ""}`}
              style={{ background: c }}
              aria-label={`color ${c}`}
              onClick={() => {
                setColor(c);
                setTool("brush");
              }}
            />
          ))}
          <label className="swatch swatch-custom" title="Custom color">
            <input
              type="color"
              value={color}
              onChange={(e) => {
                setColor(e.target.value);
                setTool("brush");
              }}
            />
          </label>
        </div>

        <div className="divider" />

        <div className="size-control">
          <input
            type="range"
            min={2}
            max={40}
            value={size}
            onChange={(e) => setSize(Number(e.target.value))}
            aria-label="Brush size"
          />
          <span
            className="size-preview"
            style={{
              width: Math.max(size * 0.7, 4),
              height: Math.max(size * 0.7, 4),
              background: tool === "eraser" ? "#94a3b8" : color,
            }}
          />
        </div>

        <div className="divider" />

        <button
          className={`tool-btn ${tool === "brush" ? "active" : ""}`}
          onClick={() => setTool("brush")}
          title="Brush"
        >
          🖌️
        </button>
        <button
          className={`tool-btn ${tool === "eraser" ? "active" : ""}`}
          onClick={() => setTool("eraser")}
          title="Eraser"
        >
          ◻️
        </button>
        <button className="tool-btn danger" onClick={handleClear} title="Clear canvas for everyone">
          🗑️
        </button>
      </footer>

      <div className="signature" style={{ borderColor: me.color }}>
        you are <strong style={{ color: me.color }}>{me.name}</strong>
      </div>
    </main>
  );
}
