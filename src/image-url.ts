const BRAVE_IMAGE_HOST = "imgs.search.brave.com";

export function resolveImageUrl(value: string): string {
  const trimmed = value.trim();
  const decoded = decodeBraveImageUrl(trimmed);
  return decoded ?? trimmed;
}

function decodeBraveImageUrl(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.hostname !== BRAVE_IMAGE_HOST) return null;

  const segments = url.pathname.split("/").filter(Boolean).slice(1);
  const payload = segments.filter((segment) => !segment.includes(":")).join("");
  if (!/^[A-Za-z0-9+/_-]+$/.test(payload)) return null;

  const normalized = payload.replaceAll("-", "+").replaceAll("_", "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const decoded = decodeBase64(padded);
  if (!decoded) return null;
  const embedded = lastAbsoluteHttpUrl(decoded);
  if (!embedded || !isHttpUrl(embedded)) return null;
  return embedded;
}

function lastAbsoluteHttpUrl(value: string): string | null {
  const indexes: number[] = [];
  const lower = value.toLowerCase();
  for (const scheme of ["https://", "http://"]) {
    let from = 0;
    while (from < lower.length) {
      const index = lower.indexOf(scheme, from);
      if (index === -1) break;
      indexes.push(index);
      from = index + scheme.length;
    }
  }
  indexes.sort((left, right) => left - right);
  const start = indexes.at(-1);
  if (start === undefined) return null;
  return value.slice(start);
}

function decodeBase64(value: string): string | null {
  try {
    const binary = atob(value);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}
