/* Backup AI for all apps on this site. Loaded by each app with one line:
     <script src="/Amazigh/ai-backup.js" data-app="Barakah" data-near="#s-k"></script>
   When Gemini is over its free limit, down or unreachable, the same question goes to Groq, then OpenRouter, and the
   answer comes back in Gemini's own format, so the apps need no other change.
   Keys are the ones saved in PerkPulse (localStorage "perkpulse_ai_providers"). No keys are written in this file. */
(() => {
  "use strict";
  if (window.AIBackup) return;
  const me = document.currentScript, APP = me?.dataset.app || document.title, NEAR = me?.dataset.near || "", PRIVATE = me?.dataset.private !== undefined;
  const STORE = "perkpulse_ai_providers", OPT = "ai_backup_options", GEM = ["gemini-3.5-flash-lite", "gemini-3.8-flash"], real = window.fetch.bind(window);
  const P = {
    groq: {name:"Groq", url:"https://api.groq.com/openai/v1/chat/completions", get:"https://console.groq.com/keys", hint:"gsk_...", text:["openai/gpt-oss-120b", "qwen/qwen3.8-27b", "openai/gpt-oss-20b"], see:["qwen/qwen3.8-27b"], pics:5},
    openrouter: {name:"OpenRouter", url:"https://openrouter.ai/api/v1/chat/completions", get:"https://openrouter.ai/settings/keys", hint:"sk-or-...", text:["openrouter/free"], see:["openrouter/free"], pics:8}
  };
  const read = k => { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch { return {}; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
  const cfg = () => { const c = read(STORE); return {...c, keys:c.keys || {}, models:c.models || {}, order:(Array.isArray(c.order) ? c.order : ["gemini", "groq", "openrouter"])}; };
  const key = id => String(cfg().keys[id] || "").trim(), opt = () => ({on:true, share:false, ...read(OPT)});
  const order = () => [...new Set([...cfg().order, "groq", "openrouter"])].filter(id => P[id] && key(id) && (id !== "openrouter" || !PRIVATE || opt().share));

  /* Gemini request -> the format Groq and OpenRouter use */
  function convert(b) {
    const g = b.generationConfig || {}, json = /json/.test(g.responseMimeType || ""), sys = (b.systemInstruction?.parts || b.system_instruction?.parts || []).map(p => p.text || "").join("\n"); let pics = 0;
    const msgs = (b.contents || []).map(c => { const a = (c.parts || []).map(p => { const d = p.inline_data || p.inlineData; if (d) { pics++; return {type:"image_url", image_url:{url:`data:${d.mime_type || d.mimeType};base64,${d.data}`}, bad:!/^image\//.test(d.mime_type || d.mimeType || "")}; } return {type:"text", text:p.text || ""}; }); return {role:c.role === "model" ? "assistant" : "user", content:a.some(x => x.type === "image_url") ? a : a.map(x => x.text).join("\n")}; });
    if (msgs.some(m => Array.isArray(m.content) && m.content.some(x => x.bad))) return null; // PDFs and sound: only Gemini reads those
    for (const m of msgs) if (Array.isArray(m.content)) m.content.forEach(x => delete x.bad);
    const rule = json ? "Reply with valid JSON only: no markdown, no comments, nothing before or after it." + (g.responseSchema ? " It must match this schema exactly, with every required field:\n" + JSON.stringify(g.responseSchema) : "") : "", s = [sys, rule].filter(Boolean).join("\n\n");
    return {json, pics, temp:g.temperature ?? .3, msgs:s ? [{role:"system", content:s}, ...msgs] : msgs};
  }
  /* Takes the JSON out of an answer that has extra words around it. Returns null when there is none. */
  function pickJson(t) { t = t.replace(/^\s*```(?:json)?/i, "").replace(/```\s*$/, "").trim(); for (const s of [t, t.slice(t.search(/[{[]/), Math.max(t.lastIndexOf("}"), t.lastIndexOf("]")) + 1)]) { try { const v = JSON.parse(s); if (v && typeof v === "object") return s; } catch {} } return null; }
  async function ask(id, q, signal) {
    const p = P[id], own = String(cfg().models[id] || "").trim(), list = [...new Set([...(own && !q.pics ? [own] : []), ...(q.pics ? p.see : p.text)])]; let why = "";
    if (q.pics > p.pics) throw new Error(`${p.name} can't take that many photos`);
    for (const model of list) {
      const c = new AbortController(), t = setTimeout(() => c.abort(), 40000), stop = () => c.abort(); if (signal?.aborted) stop(); signal?.addEventListener("abort", stop);
      try {
        const r = await real(p.url, {method:"POST", signal:c.signal, headers:{"Content-Type":"application/json", Authorization:"Bearer " + key(id)}, body:JSON.stringify({model, messages:q.msgs, temperature:q.temp})});
        const j = await r.json().catch(() => ({}));
        if (r.status === 401) throw Object.assign(new Error(`${p.name} didn't accept the key`), {stop:1});
        if (!r.ok || j.error) { why = r.status === 429 ? `${p.name}'s free limit is reached` : r.status === 413 ? `That was too long for ${p.name}'s free plan` : `${p.name}: ${String(j.error?.message || "error " + r.status).slice(0, 120)}`; continue; }
        let text = String(j.choices?.[0]?.message?.content || "").replace(/<think>[\s\S]*?<\/think>/g, "").trim(); if (q.json) text = pickJson(text);
        if (text) return {text, model:j.model || model}; why = `${p.name} sent an unusable answer`;
      } catch (e) { if (e.stop || signal?.aborted) throw e; why = e.name === "AbortError" ? `${p.name} took too long` : `Couldn't reach ${p.name}`; }
      finally { clearTimeout(t); signal?.removeEventListener("abort", stop); }
    }
    throw new Error(why || `${p.name} didn't answer`);
  }
  async function backup(body, signal) {
    if (!opt().on) return null; const q = convert(body); if (!q) return null;
    for (const id of order()) { try { const a = await ask(id, q, signal); write("ai_backup_last", {t:Date.now(), app:APP, by:P[id].name}); note(`Gemini isn't available right now, so ${P[id].name} answered.`); return a; } catch (e) { if (signal?.aborted) throw e; } }
    return null;
  }
  const asGemini = (a, sse) => { const o = JSON.stringify({candidates:[{content:{role:"model", parts:[{text:a.text}]}, finishReason:"STOP"}], modelVersion:a.model}); return new Response(sse ? `data: ${o}\r\n\r\n` : o, {status:200, headers:{"Content-Type":sse ? "text/event-stream" : "application/json"}}); };

  window.fetch = async function (input, init) {
    const url = typeof input === "string" ? input : input?.url || String(input);
    if (!url.startsWith("https://generativelanguage.googleapis.com/") || !/:\s*(generateContent|streamGenerateContent)/.test(url) || typeof init?.body !== "string" || init.noBackup) return real(input, init);
    let b; try { b = JSON.parse(init.body); } catch { return real(input, init); }
    /* Live web lookups and spoken audio: only Gemini can do these. A guess from memory would look like fresh news. */
    if (b.tools || b.generationConfig?.responseModalities || /tts/.test(url)) return real(input, init);
    let res = null, err = null; try { res = await real(input, init); } catch (e) { err = e; if (init.signal?.aborted || !navigator.onLine) throw e; }
    if (res && res.status !== 429 && res.status < 500) return res;
    /* Another Gemini model has its own free limit, so try that before leaving Google */
    if (res) for (const m of GEM) { if (url.includes("/" + m + ":")) continue; try { const r = await real(url.replace(/\/models\/[^:?]+:/, `/models/${m}:`), init); if (r.ok) return r; } catch (e) { if (init.signal?.aborted) throw e; } }
    const a = await backup(b, init.signal); if (a) return asGemini(a, /alt=sse/.test(url));
    if (err) throw err; return res;
  };

  /* ---------- the small settings window ---------- */
  const CSS = `:host{all:initial} *{box-sizing:border-box;font-family:-apple-system,"Segoe UI",Roboto,sans-serif} dialog{border:0;border-radius:18px;padding:20px;width:min(94vw,440px);max-height:90vh;overflow:auto;background:#fff;color:#16211f;font-size:16px;line-height:1.45} dialog::backdrop{background:rgba(0,0,0,.55)} h2{font-size:21px;margin:0 0 6px} p{margin:0 0 12px;color:#4c5c59;font-size:15px} label{display:block;font-weight:700;margin:16px 0 6px} .r{display:flex;gap:8px} input[type=password],input[type=text]{flex:1;min-width:0;font-size:16px;padding:11px 12px;border:1.5px solid #b9c6c3;border-radius:10px;background:#fff;color:#16211f} button{font-size:15px;font-weight:700;border:0;border-radius:10px;padding:0 14px;min-height:44px;background:#e5eceb;color:#16211f;cursor:pointer} .go{background:#0b6e69;color:#fff} a{color:#0b6e69} small{display:block;color:#4c5c59;font-size:14px;margin-top:6px;overflow-wrap:anywhere} .ok{color:#17663d} .no{color:#a5231b} .c{display:flex;gap:10px;align-items:flex-start;font-weight:400;font-size:15px} .c input{width:22px;height:22px;margin:0;flex:none} .f{display:flex;justify-content:flex-end;gap:8px;margin-top:20px} :focus-visible{outline:3px solid #f6b72c;outline-offset:2px} .t{position:fixed;left:14px;right:14px;top:max(14px,env(safe-area-inset-top));margin:auto;max-width:460px;background:#16211f;color:#fff;border:0;border-radius:12px;padding:12px 15px;font-size:15px} @media(prefers-color-scheme:dark){dialog{background:#182c2c;color:#e6f1ef} p,small{color:#a8c0bc} input[type=password],input[type=text]{background:#0f1f1f;color:#e6f1ef;border-color:#3e5a57} button{background:#29423f;color:#e6f1ef} .go{background:#57c7b8;color:#06302d} a{color:#7fd8cb} .ok{color:#6fd79b} .no{color:#ff9a91}}`;
  const make = html => { const h = document.createElement("div"); h.setAttribute("data-ai-backup", ""); const s = h.attachShadow({mode:"open"}); s.innerHTML = `<style>${CSS}</style>${html}`; document.body.append(h); return [h, s]; };
  let last = 0;
  function note(m) { if (Date.now() - last < 15000 || !document.body) return; last = Date.now(); const [h, s] = make(`<div class="t" role="status" popover="manual"></div>`), t = s.querySelector(".t"); t.textContent = m; try { t.showPopover(); } catch {} setTimeout(() => h.remove(), 5000); }
  function open() {
    const o = opt(), l = read("ai_backup_last"), [h, s] = make(`<dialog aria-labelledby="h"><h2 id="h">Backup AI</h2><p>When Gemini hits its free limit or is down, your question goes to the next one here. Save the keys once and every app in this browser uses them.</p>
      ${Object.entries(P).map(([id, p]) => `<label for="${id}">${p.name}</label><div class="r"><input id="${id}" type="password" placeholder="${p.hint}" autocomplete="off" autocapitalize="off" spellcheck="false"><button type="button" data-test="${id}">Test</button></div><small id="${id}-m"><a href="${p.get}" target="_blank" rel="noopener">Get a free key</a></small>`).join("")}
      <label class="c"><input type="checkbox" id="on" ${o.on ? "checked" : ""}><span>Use backups when Gemini isn't available</span></label>
      ${PRIVATE ? `<label class="c"><input type="checkbox" id="share" ${o.share ? "checked" : ""}><span>Also let OpenRouter help in Amazigh, IronPulse and My Garage. Its free models may keep or learn from what you send, so this is off for your more personal apps.</span></label>` : ""}
      <small>Live web lookups, PDFs and spoken audio always need Gemini.${l.t ? ` Last used: ${l.by}, ${new Date(l.t).toLocaleString([], {month:"short", day:"numeric", hour:"numeric", minute:"2-digit"})}.` : ""}</small>
      <div class="f"><button type="button" id="x">Cancel</button><button type="button" class="go" id="save">Save</button></div></dialog>`);
    const d = s.querySelector("dialog"), $ = i => s.getElementById(i), put = () => { const c = cfg(); for (const id in P) c.keys[id] = $(id).value.trim(); return write(STORE, c); };
    for (const id in P) $(id).value = key(id);
    s.querySelectorAll("[data-test]").forEach(b => b.onclick = async () => { const id = b.dataset.test, m = $(id + "-m"), was = localStorage.getItem(STORE); if (!$(id).value.trim()) { m.className = "no"; m.textContent = "Paste a key first."; return; } m.className = ""; m.textContent = "Testing"; b.disabled = true; put(); try { const a = await ask(id, {pics:0, json:false, temp:0, msgs:[{role:"user", content:"Reply with the single word OK."}]}); m.className = "ok"; m.textContent = `Working (${a.model}).`; } catch (e) { m.className = "no"; m.textContent = e.message + "."; } if (was === null) localStorage.removeItem(STORE); else localStorage.setItem(STORE, was); b.disabled = false; });
    $("x").onclick = () => d.close(); $("save").onclick = () => { const ok = put(); write(OPT, {...opt(), on:$("on").checked, ...($("share") ? {share:$("share").checked} : {})}); d.close(); last = 0; note(ok ? "Backup AI saved for all your apps in this browser." : "This browser is blocking storage, so the keys weren't saved."); window.dispatchEvent(new Event("aibackup")); };
    d.onclose = () => h.remove(); d.showModal();
  }
  /* Adds a "Backup AI" button under the app's own Gemini key box, whenever that box is on screen */
  function place() { const i = NEAR && document.querySelector(NEAR); if (!i) return; const up = i.parentElement, host = i.closest("label") || (up.querySelectorAll("input,select,textarea").length === 1 && up.children.length < 5 ? up : i); if (host.nextElementSibling?.dataset?.aib) return; const n = order().length, b = document.createElement("button"); b.type = "button"; b.dataset.aib = "1"; b.textContent = n ? `Backup AI: ${order().map(x => P[x].name).join(", ")}` : "Add a backup AI"; b.style.cssText = "display:block;margin:10px 0;min-height:44px;padding:8px 14px;border:1.5px solid currentColor;border-radius:10px;background:transparent;color:inherit;font:700 15px/1.3 inherit;opacity:.9;cursor:pointer;text-align:left"; b.onclick = e => { e.preventDefault(); e.stopPropagation(); open(); }; host.after(b); }
  let q = 0; const later = () => { if (!q) q = setTimeout(() => { q = 0; place(); }, 120); };
  const begin = () => { place(); if (NEAR) new MutationObserver(later).observe(document.body, {childList:true, subtree:true}); window.addEventListener("aibackup", () => { document.querySelectorAll("[data-aib]").forEach(b => b.remove()); place(); }); };
  document.body ? begin() : document.addEventListener("DOMContentLoaded", begin);
  window.AIBackup = {open, ask:(body, signal) => backup(body, signal), ready:() => opt().on && order().length > 0};
})();
