export function redirectToLogin() {
  if (typeof window !== "undefined" && window.location.pathname !== "/login") {
    window.location.replace("/login");
  }
}

export class AuthenticationRedirectError extends Error {
  constructor() {
    super("Authentication required.");
    this.name = "AuthenticationRedirectError";
  }
}

function isLoginRedirect(response: Response) {
  if (!response.redirected || typeof window === "undefined") return false;
  try {
    return new URL(response.url, window.location.href).pathname.replace(/\/+$/, "") === "/login";
  } catch {
    return false;
  }
}

export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...init?.headers } });
  if (r.status === 401 || isLoginRedirect(r)) {
    redirectToLogin();
    throw new AuthenticationRedirectError();
  }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((d as { error?: string }).error ?? "Request failed.");
  return d as T;
}
export const hueOf = (id: string) => [...id].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
export async function uploadFile(file: File, type: "IMAGE" | "AUDIO", onProgress: (n: number) => void): Promise<string> {
  const s = await api<{ uploadUrl: string; fileUrl: string }>("/api/uploads/sign", { method: "POST", body: JSON.stringify({ type, fileName: file.name, mimeType: file.type, size: file.size }) });
  await new Promise<void>((res, rej) => {
    const x = new XMLHttpRequest(); x.open("PUT", s.uploadUrl); x.setRequestHeader("Content-Type", file.type);
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    x.onload = () => (x.status < 300 ? res() : rej(new Error("Upload failed."))); x.onerror = () => rej(new Error("Upload failed. Check the R2 bucket's CORS rules."));
    x.send(file);
  });
  return s.fileUrl;
}
