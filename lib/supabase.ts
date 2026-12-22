import { createClient } from "@supabase/supabase-js";

// Trimmed, with trailing slashes stripped, to match the landing repo. A value
// pasted into a hosting panel with a stray slash or newline builds a malformed
// request URL, and the landing site already lost an afternoon to exactly that.
const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim().replace(/\/+$/, "");
const anonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "").trim();

/** False when .env is missing — callers fall back to the bundled defaults. */
export const isSupabaseConfigured = Boolean(url && anonKey);

export const supabase = createClient(url || "http://localhost", anonKey || "public-anon-key", {
  auth: { persistSession: false },
});

export const MEDIA_BUCKET = "media";

/** Send video directly to Storage. Retries resume at the server's last offset. */
export async function uploadVideo(file: File, signal: AbortSignal, progress: (percent: number) => void) {
  if (!isSupabaseConfigured) throw new Error("Supabase is not configured.");
  if (!file.size || !/\.mp4$/i.test(file.name) || (file.type && file.type !== "video/mp4")) {
    throw new Error("Choose a non-empty MP4 video.");
  }

  // Reject corrupt or unsupported clips before transferring a large file.
  const preview = document.createElement("video");
  const objectUrl = URL.createObjectURL(file);
  try {
    await new Promise<void>((resolve, reject) => {
      preview.onloadedmetadata = () => preview.videoWidth && preview.videoHeight ? resolve() : reject();
      preview.onerror = () => reject();
      signal.addEventListener("abort", () => reject(), { once: true });
      preview.preload = "metadata";
      preview.src = objectUrl;
    });
  } catch {
    throw new Error("This video cannot play in your browser. Export an H.264 MP4 and try again.");
  } finally {
    URL.revokeObjectURL(objectUrl);
  }

  const { Upload } = await import("tus-js-client");
  const { data: { session } } = await supabase.auth.getSession();
  signal.throwIfAborted();
  const storage = url.replace(/\.supabase\.co$/, ".storage.supabase.co");
  const path = `hero-${crypto.randomUUID()}.mp4`;
  await new Promise<void>((resolve, reject) => {
    const upload = new Upload(file, {
      endpoint: `${storage}/storage/v1/upload/resumable`,
      headers: { apikey: anonKey, authorization: `Bearer ${session?.access_token ?? anonKey}` },
      metadata: { bucketName: MEDIA_BUCKET, objectName: path, contentType: "video/mp4", cacheControl: "31536000" },
      chunkSize: 6 * 1024 * 1024,
      uploadDataDuringCreation: true,
      storeFingerprintForResuming: false,
      retryDelays: [0, 1500, 3000, 5000, 10000],
      onProgress: (sent, total) => progress(Math.min(99, Math.floor(sent / total * 100))),
      onSuccess: () => resolve(),
      onError: (error) => {
        const code = "originalResponse" in error ? error.originalResponse?.getStatus() : undefined;
        if (code === 413 || /exceed|too large|maximum size/i.test(error.message)) {
          reject(new Error("Video exceeds the Supabase upload limit. Compress it or increase the project and media bucket limits."));
        } else if (code === 401 || code === 403) {
          reject(new Error("Upload denied. Check your session and the media bucket upload policy."));
        } else {
          reject(new Error(`Video upload failed${code ? ` (HTTP ${code})` : ""}. Check your connection and that media allows video/mp4.`));
        }
      },
    });
    signal.addEventListener("abort", () => {
      void upload.abort();
      reject(signal.reason);
    }, { once: true });
    upload.start();
  });
  return supabase.storage.from(MEDIA_BUCKET).getPublicUrl(path).data.publicUrl;
}

/** Uploads a file to the public `media` bucket and returns its public URL. */
export async function uploadMedia(file: File): Promise<string> {
  // Collapse anything that is not a word character, dot or dash, then guard
  // against a name that sanitises away to nothing or to bare dots.
  const safeName = file.name.replace(/[^\w.-]+/g, "-").replace(/^[.\-]+/, "").toLowerCase();
  const path = `${Date.now()}-${safeName || "upload"}`;

  const { error } = await supabase.storage
    .from(MEDIA_BUCKET)
    .upload(path, file, { cacheControl: "31536000", upsert: false });

  // The filename is in the message on purpose: an upload failure is otherwise
  // impossible to diagnose from a screenshot.
  if (error) throw new Error(`${error.message} (file: ${file.name} -> ${path})`);

  return supabase.storage.from(MEDIA_BUCKET).getPublicUrl(path).data.publicUrl;
}
