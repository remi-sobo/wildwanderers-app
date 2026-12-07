// Read a video file's length in the browser, from its metadata only. Returns
// null when the browser cannot tell, which is fine: clip_seconds is optional.
export function readClipSeconds(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    if (typeof document === "undefined") return resolve(null);
    const video = document.createElement("video");
    const url = URL.createObjectURL(file);
    const done = (value: number | null) => {
      URL.revokeObjectURL(url);
      resolve(value);
    };
    const timer = setTimeout(() => done(null), 5000);
    video.preload = "metadata";
    video.muted = true;
    video.onloadedmetadata = () => {
      clearTimeout(timer);
      const d = video.duration;
      done(Number.isFinite(d) && d > 0 ? Math.round(d * 100) / 100 : null);
    };
    video.onerror = () => {
      clearTimeout(timer);
      done(null);
    };
    video.src = url;
  });
}
