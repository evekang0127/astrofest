// 본인이 허락한 구글 클래스룸 과제를 가져와 본인만 볼 수 있는 표에 넣는다.
import { createClient } from "npm:@supabase/supabase-js@2.121.0";
import { accessToken, collect, seal, Stop, unseal } from "./core.ts";

const SITE = "https://suhaeng-alimi.pages.dev";
const headers = { "access-control-allow-origin": SITE, "access-control-allow-headers": "authorization, apikey, content-type, x-client-info", "access-control-allow-methods": "POST, OPTIONS", "content-type": "application/json", "vary": "origin" };
const send = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
const env = (k: string) => Deno.env.get(k) || "";
// 구글 로그인 주소에도 나오는 공개 값이다. 비밀 값은 서버의 Secrets에만 둔다.
const CLIENT_ID = "942259267113-t81635sgqi62n31mmmbqbvlcj6itheqj.apps.googleusercontent.com";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return send({ error: "google" }, 405);
  const admin = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer /i, "");
  const { data: { user } } = await admin.auth.getUser(jwt);
  if (!user) return send({ error: "google" }, 401);
  // 학교 계정인지는 데이터베이스 규칙에 묻는다
  const mine = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), { global: { headers: { authorization: "Bearer " + jwt } }, auth: { persistSession: false } });
  const { data: me } = await mine.rpc("sp_me"); if (!me?.allowed) return send({ error: "google" }, 403);

  const id = env("SP_GOOGLE_CLIENT_ID") || CLIENT_ID, secret = env("SP_GOOGLE_CLIENT_SECRET"); if (!secret) return send({ error: "setup" }, 503);
  const { action, token } = await req.json().catch(() => ({}));
  const { data: link } = await admin.from("sp_classroom_link").select("token,synced_at,error").eq("user_id", user.id).maybeSingle();
  const ok = (r: { error: unknown }) => { if (r.error) throw r.error; };
  try {
    if (action === "disconnect") {
      if (link) { try { await fetch("https://oauth2.googleapis.com/revoke", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: await unseal(secret, link.token) }) }); } catch { /* 이미 끊겼으면 넘어간다 */ } }
      ok(await admin.from("sp_classroom").delete().eq("user_id", user.id)); ok(await admin.from("sp_classroom_link").delete().eq("user_id", user.id));
      return send({ ok: true });
    }
    let refresh: string;
    if (action === "connect" && typeof token === "string" && token.length < 2000) refresh = token;
    else if (action === "sync" && link) { if (link.synced_at && !link.error && Date.now() - new Date(link.synced_at).getTime() < 60e3) return send({ ok: true }); refresh = await unseal(secret, link.token); }
    else return send({ error: "expired" }, 400);

    const works = await collect(fetch, await accessToken(fetch, id, secret, refresh));
    if (action === "connect") ok(await admin.from("sp_classroom_link").upsert({ user_id: user.id, token: await seal(secret, refresh), error: null }));
    const { data: old, error } = await admin.from("sp_classroom").select("work_id,submitted,status").eq("user_id", user.id); if (error) throw error;
    const was = new Map(old.map((o) => [o.work_id, o]));
    // 클래스룸에 새로 제출한 과제는 완료로 바꾸고, 본인이 표시한 상태는 그대로 둔다
    if (works.length) ok(await admin.from("sp_classroom").upsert(works.map((w) => ({ ...w, user_id: user.id, status: w.submitted && !was.get(w.work_id)?.submitted ? "done" : was.get(w.work_id)?.status || "todo" }))));
    const now = new Set(works.map((w) => w.work_id)), gone = old.map((o) => o.work_id).filter((w) => !now.has(w));
    if (gone.length) ok(await admin.from("sp_classroom").delete().eq("user_id", user.id).in("work_id", gone));
    ok(await admin.from("sp_classroom_link").update({ synced_at: new Date().toISOString(), error: null }).eq("user_id", user.id));
    return send({ ok: true, count: works.length });
  } catch (e) {
    const why = e instanceof Stop ? e.message : "google"; if (!(e instanceof Stop)) console.error("sp-classroom", (e as Error)?.message);
    if (link && why !== "google") await admin.from("sp_classroom_link").update({ error: why }).eq("user_id", user.id);
    return send({ error: why }, 400);
  }
});
