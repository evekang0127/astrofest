// 구글 클래스룸 과제를 읽어 우리 표의 모양으로 바꾸는 부분(테스트할 수 있게 따로 둔다)
export type Work = { work_id: string; course_id: string; course_name: string; title: string; detail: string; link: string; due_at: string; submitted: boolean };
export class Stop extends Error {}
const API = "https://classroom.googleapis.com/v1/";
type Get = typeof fetch;

export async function accessToken(get: Get, id: string, secret: string, refresh: string): Promise<string> {
  const r = await get("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: id, client_secret: secret, refresh_token: refresh, grant_type: "refresh_token" }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Stop(j.error === "invalid_grant" ? "expired" : j.error === "invalid_client" ? "setup" : "google");
  return j.access_token;
}
async function all(get: Get, token: string, path: string, key: string, query: Record<string, string>) {
  const out: any[] = []; let page = "";
  for (let i = 0; i < 10; i++) {
    const r = await get(API + path + "?" + new URLSearchParams({ pageSize: "100", ...query, ...(page ? { pageToken: page } : {}) }), { headers: { authorization: "Bearer " + token } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const t = JSON.stringify(j);
      throw new Stop(/SERVICE_DISABLED|has not been used/.test(t) ? "off" : r.status === 401 ? "expired" : /insufficient|SCOPE/i.test(t) ? "scope" : "google");
    }
    out.push(...(j[key] || [])); page = j.nextPageToken || ""; if (!page) break;
  }
  return out;
}
// 구글은 마감 날짜와 시각을 세계 표준시로 준다. 시각이 없으면 그날 밤 11시 59분(한국 시간)으로 본다.
export function dueAt(d?: { year?: number; month?: number; day?: number }, t?: { hours?: number; minutes?: number }): string | null {
  if (!d?.year || !d.month || !d.day) return null;
  return new Date(t && (t.hours !== undefined || t.minutes !== undefined) ? Date.UTC(d.year, d.month - 1, d.day, t.hours || 0, t.minutes || 0) : Date.UTC(d.year, d.month - 1, d.day, 14, 59)).toISOString();
}
export async function collect(get: Get, token: string, now = Date.now()): Promise<Work[]> {
  const courses = (await all(get, token, "courses", "courses", { studentId: "me", courseStates: "ACTIVE" })).slice(0, 40), out: Work[] = [];
  await Promise.all(courses.map(async (c) => {
    const [works, subs] = await Promise.all([
      all(get, token, `courses/${c.id}/courseWork`, "courseWork", { orderBy: "dueDate desc" }),
      all(get, token, `courses/${c.id}/courseWork/-/studentSubmissions`, "studentSubmissions", { userId: "me" }),
    ]);
    const done = new Set(subs.filter((s) => s.state === "TURNED_IN" || s.state === "RETURNED").map((s) => s.courseWorkId));
    for (const w of works) {
      const due = dueAt(w.dueDate, w.dueTime); if (!due || new Date(due).getTime() < now - 60 * 864e5) continue;
      out.push({ work_id: String(w.id).slice(0, 60), course_id: String(c.id).slice(0, 60), course_name: String(c.name || "클래스룸").slice(0, 60), title: String(w.title || "과제").slice(0, 200), detail: String(w.description || "").slice(0, 1000), link: String(w.alternateLink || "").startsWith("https://classroom.google.com/") ? w.alternateLink : "", due_at: due, submitted: done.has(w.id) });
    }
  }));
  return out.sort((a, b) => a.due_at < b.due_at ? 1 : -1).slice(0, 300);
}
// 연결 정보는 구글 비밀 값으로 만든 열쇠로 암호화해서 저장한다. 표만 새어 나가면 쓸 수 없다.
const key = async (secret: string) => crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", new TextEncoder().encode("sp-classroom:" + secret)), "AES-GCM", false, ["encrypt", "decrypt"]);
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)), raw = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export async function seal(secret: string, text: string) { const iv = crypto.getRandomValues(new Uint8Array(12)); return b64(iv) + "." + b64(new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(secret), new TextEncoder().encode(text)))); }
export async function unseal(secret: string, sealed: string) { const [iv, body] = sealed.split("."); try { return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: raw(iv) }, await key(secret), raw(body))); } catch { throw new Stop("expired"); } }
