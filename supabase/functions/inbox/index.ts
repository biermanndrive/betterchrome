// Better Chrome · Inbox-Empfänger für den iPhone-Kurzbefehl
// Prüft den persönlichen Schlüssel (nur als SHA-256-Hash gespeichert),
// legt den Eintrag in inbox_items an und speichert echte Bilder privat im Bucket "inbox".
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function sha256Hex(text: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function base64ToBytes(b64: string) {
  const clean = b64.replace(/^data:[^,]+,/, "").replace(/\s/g, "");
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// Nur echte Bilder annehmen – erkennt das Format an den ersten Bytes.
function imageType(b: Uint8Array): { ext: string; mime: string } | null {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: "jpg", mime: "image/jpeg" };
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { ext: "png", mime: "image/png" };
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return { ext: "gif", mime: "image/gif" };
  const tag = (i: number) => String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);
  if (tag(0) === "RIFF" && tag(8) === "WEBP") return { ext: "webp", mime: "image/webp" };
  if (tag(4) === "ftyp" && /^(heic|heix|hevc|mif1|msf1|avif)$/.test(tag(8))) {
    return tag(8) === "avif" ? { ext: "avif", mime: "image/avif" } : { ext: "heic", mime: "image/heic" };
  }
  return null;
}

const str = (v: unknown) => (v == null ? "" : String(v)).trim();

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "method" }, 405);

  let data: Record<string, unknown> = {};
  try { data = await req.json(); } catch { return json({ ok: false, error: "json" }, 400); }

  const token = str(data.token);
  if (!token) return json({ ok: false, error: "token" }, 401);
  const { data: tok } = await admin
    .from("api_tokens").select("id, user_id").eq("token_hash", await sha256Hex(token)).maybeSingle();
  if (!tok) return json({ ok: false, error: "token" }, 401);

  // Der Schlüssel darf nie als Inhalt gespeichert werden.
  const clean = (v: unknown) => str(v).split(token).join("").trim();

  const rawText = str(data.text);
  const rawUrl = clean(data.url);
  let url = rawUrl.split("\n")[0].trim();
  let text = clean(data.text);
  // Kein Link? Dann ist es geteilter Text.
  if (url && !/^https?:\/\//i.test(url)) { if (!text) text = rawUrl; url = ""; }
  if (text === url) text = "";
  let note = clean(data.note);
  if (note === text) note = "";
  if (note === url) note = "";
  const source = str(data.source) || "iPhone";

  // iOS wandelt geteilten Text (z. B. Apple Notizen) zusätzlich in ein Bild um.
  // Ein Bild zählt nur, wenn kein Text geteilt wurde. Fotos aus der Galerie liefern als
  // „Text“ nur ihren Dateinamen (IMG_0593, IMG_0593.HEIC, PXL_2026…) – das ist kein Text.
  const isFileName = (t: string) =>
    /^(IMG|DSC|DSCF|PXL|MVIMG|FullSizeRender|Screenshot|Bildschirmfoto|Foto|Photo|image)[\w\-. ]{0,60}$/i.test(t) ||
    /^[\w\- .]{1,80}\.(jpe?g|png|heic|heif|gif|webp|dng|tiff?)$/i.test(t);
  if (isFileName(text)) text = "";
  const textShared = !!text || !!url || rawText === token;

  let file_path: string | null = null;
  const image = str(data.image);
  if (image && image.length > 64 && textShared) console.log("Bild ignoriert: Text oder Link geteilt");
  if (image && image.length > 64 && !textShared) {
    try {
      const bytes = base64ToBytes(image);
      const type = imageType(bytes);
      console.log(`Bild: ${type?.ext ?? "unbekannt"}, ${Math.round(bytes.length / 1024)} KB`);
      if (type && bytes.length < 15 * 1024 * 1024) {
        file_path = `${tok.user_id}/${crypto.randomUUID()}.${type.ext}`;
        const { error } = await admin.storage.from("inbox").upload(file_path, bytes, { contentType: type.mime });
        if (error) { console.error(error); file_path = null; }
      }
    } catch (_) { /* kein Bild */ }
  }

  if (!url && !text && !note && !file_path) return json({ ok: false, error: "empty" }, 400);

  const { data: row, error } = await admin.from("inbox_items")
    .insert({ user_id: tok.user_id, url: url || null, text: text || null, note: note || null, source, file_path })
    .select("id").single();
  if (error) { console.error(error); return json({ ok: false, error: "db" }, 500); }

  await admin.from("api_tokens").update({ last_used_at: new Date().toISOString() }).eq("id", tok.id);
  return json({ ok: true, id: row.id });
});
