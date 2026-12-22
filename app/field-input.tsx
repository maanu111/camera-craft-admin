"use client";

import { useRef, useState } from "react";
import ReactPlayer from "react-player";
import type { Field } from "@/lib/content";
import { uploadMedia, uploadVideo } from "@/lib/supabase";

type Row = Record<string, unknown>;

/* ------------------------------------------------------------------ */
/*  Media uploads                                                     */
/* ------------------------------------------------------------------ */

function MediaInput({
  field,
  value,
  onChange,
  onBusy,
}: {
  field: Extract<Field, { type: "image" | "video" }>;
  value: string;
  onChange: (next: string) => void;
  onBusy?: (busy: boolean) => void;
}) {
  const video = field.type === "video";
  const controller = useRef<AbortController | null>(null);
  const [percent, setPercent] = useState(0);
  const [fileInfo, setFileInfo] = useState("");
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  function useLink() {
    try {
      const url = new URL(link.trim());
      if (url.username || url.password || (url.protocol !== "https:" &&
        !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)))) {
        throw new Error();
      }
      setError("");
      onChange(url.href);
      setLink("");
    } catch {
      setError("Enter a public HTTPS video URL.");
    }
  }

  async function send(file: File | undefined) {
    if (!file || controller.current) return;
    if (!video && !file.type.startsWith("image/")) {
      setError("Choose an image file.");
      return;
    }
    const task = new AbortController();
    controller.current = task;
    setBusy(true);
    onBusy?.(true);
    setPercent(0);
    setFileInfo(`${file.name} · ${(file.size / 1e6).toFixed(1)} MB`);
    setError("");
    try {
      const next = video ? await uploadVideo(file, task.signal, setPercent) : await uploadMedia(file);
      if (!task.signal.aborted) onChange(next);
    } catch (e) {
      if (!task.signal.aborted) setError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      controller.current = null;
      setBusy(false);
      onBusy?.(false);
    }
  }

  return (
    <div className="a-media" data-video={video || undefined}>
      {value ? (
        <div className="a-preview">
          {video ? (
            value === "/homepage-sample.mp4" ? <span>Homepage sample video</span> :
              ReactPlayer.canPlay?.(value) && !/\.(mp4|webm|ogv|mov|m4v)(?:$|[?#])/i.test(value) ? (
                <div className="a-video-preview">
                  <ReactPlayer key={value} src={value} controls muted playsInline width="100%" height="100%"
                    onError={() => setError("Preview unavailable. Check that the video allows embedding.")} />
                </div>
              ) : (
                <video src={value} controls muted playsInline preload="metadata" aria-label={field.label}
                  onError={() => setError("Preview unavailable. Check that the link serves a playable video.")} />
              )
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={value} alt="" />
          )}
          <div className="a-preview-actions">
            <button type="button" className="a-btn a-btn-ghost" onClick={() => inputRef.current?.click()} disabled={busy}>
              {busy ? "Uploading…" : "Replace"}
            </button>
            <button type="button" className="a-link" disabled={busy} onClick={() => { setError(""); onChange(""); }}>
              Remove
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="a-drop"
          data-dragging={dragging || undefined}
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void send(e.dataTransfer.files?.[0]);
          }}
          disabled={busy}
        >
          <strong>{busy ? "Uploading…" : video ? "Choose an MP4 video" : "Choose an image"}</strong>
          <span>or drag it here</span>
        </button>
      )}

      <input
        id={`f-${field.key}`}
        ref={inputRef}
        type="file"
        accept={video ? "video/mp4,.mp4" : "image/*"}
        disabled={busy}
        onChange={(e) => {
          void send(e.target.files?.[0]);
          e.target.value = "";
        }}
        hidden
      />

      {video && (
        <div className="a-video-link">
          <input className="a-input" type="url" placeholder="https://…" aria-label={`${field.label} link`}
            value={link} disabled={busy} onChange={(event) => setLink(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter" && link.trim()) useLink(); }} />
          <button className="a-btn a-btn-ghost" type="button" disabled={busy || !link.trim()}
            onClick={useLink}>Use link</button>
        </div>
      )}
      {video && busy ? (
        <div className="a-transfer">
          <span>{fileInfo}</span>
          <progress aria-label="Upload progress" max={100} value={percent} />
          <span>{percent}%</span>
          <button className="a-link" type="button" onClick={() => controller.current?.abort()}>Cancel</button>
        </div>
      ) : null}
      {error ? <p className="a-error" role="alert">{error}</p> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Repeating list of sub-records                                      */
/* ------------------------------------------------------------------ */

function ListInput({
  field,
  value,
  onChange,
}: {
  field: Extract<Field, { type: "list" }>;
  value: Row[];
  onChange: (next: Row[]) => void;
}) {
  const rows = Array.isArray(value) ? value : [];
  // Delete used to fire on the first click, destroying a whole block with no
  // undo. It now arms on the first click and disarms itself after 3s.
  const [confirming, setConfirming] = useState<number | null>(null);

  const update = (index: number, key: string, next: unknown) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, [key]: next } : row)));

  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= rows.length) return;
    const next = [...rows];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };

  return (
    <div className="a-list">
      {rows.map((row, index) => (
        <div className="a-item" key={index}>
          <div className="a-item-bar">
            <span>
              {field.singular} {index + 1}
            </span>
            <div className="a-item-actions">
              <button type="button" onClick={() => move(index, -1)} disabled={index === 0} aria-label="Move up">
                ↑
              </button>
              <button
                type="button"
                onClick={() => move(index, 1)}
                disabled={index === rows.length - 1}
                aria-label="Move down"
              >
                ↓
              </button>
              <button
                type="button"
                className="a-del"
                data-armed={confirming === index || undefined}
                onClick={() => {
                  if (confirming === index) {
                    onChange(rows.filter((_, i) => i !== index));
                    setConfirming(null);
                  } else {
                    setConfirming(index);
                    setTimeout(() => setConfirming((current) => (current === index ? null : current)), 3000);
                  }
                }}
                aria-label={
                  confirming === index ? `Confirm delete ${field.singular}` : `Delete ${field.singular}`
                }
              >
                {confirming === index ? "Confirm?" : "Delete"}
              </button>
            </div>
          </div>
          <div className="a-item-body">
            {field.fields.map((sub) => (
              <FieldInput
                key={sub.key}
                field={sub}
                value={row[sub.key]}
                onChange={(next) => update(index, sub.key, next)}
              />
            ))}
          </div>
        </div>
      ))}

      <button type="button" className="a-btn a-btn-ghost" onClick={() => onChange([...rows, {}])}>
        + Add {field.singular}
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */

export default function FieldInput({
  field,
  value,
  onChange,
  onBusy,
}: {
  field: Field;
  value: unknown;
  onChange: (next: unknown) => void;
  onBusy?: (busy: boolean) => void;
}) {
  if (field.type === "list") {
    return (
      <div className="a-field">
        <label className="a-label">{field.label}</label>
        <ListInput field={field} value={(value as Row[]) ?? []} onChange={onChange} />
      </div>
    );
  }

  const text = typeof value === "string" ? value : value == null ? "" : String(value);

  return (
    <div className="a-field">
      <label className="a-label" htmlFor={`f-${field.key}`}>
        {field.label}
      </label>

      {field.type === "image" || field.type === "video" ? (
        <MediaInput field={field} value={text} onChange={onChange} onBusy={onBusy} />
      ) : field.type === "textarea" ? (
        <textarea id={`f-${field.key}`} className="a-input" rows={3} value={text} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input
          id={`f-${field.key}`}
          className="a-input"
          type={field.type === "url" ? "text" : "text"}
          value={text}
          onChange={(e) => onChange(e.target.value)}
        />
      )}

      {field.help ? <p className="a-hint">{field.help}</p> : null}
    </div>
  );
}
