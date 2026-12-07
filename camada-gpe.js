/* Programação GPE – camada para rodar FORA do Claude (Netlify), com o banco no SUPABASE.
   Imita window.claude.use("db" | "assets" | "downloads" | "user") usando a tabela public.documentos
   (criada pelo GPE_SUPABASE.sql) e o bucket "midia". Dentro do Claude não faz nada. */
(function () {
  if (window.claude && window.claude.use) return;
  // ====== CONFIGURAÇÃO DO SEU PROJETO SUPABASE ======
  const SUPABASE_URL = "https://eyqbihvatzcjismsszvs.supabase.co";
  const SUPABASE_ANON = "sb_publishable_ekN-TZqBKMwRs6aGHPPejg_rLkBgjgv";
  // ==================================================
  window.GPE_NETLIFY = true;
  // endereço público das fotos e vídeos no Supabase (bucket "midia")
  window.GPE_BLOB_URL = (id) => SUPABASE_URL + "/storage/v1/object/public/midia/" + id;
  const erro = (code, message) => Object.assign(new Error(message || code), { code });
  const novoId = () => { const c = "abcdefghijklmnopqrstuvwxyz0123456789"; let s = ""; crypto.getRandomValues(new Uint8Array(20)).forEach(x => s += c[x % 36]); return s; };
  const sessaoId = () => { try { return JSON.parse(localStorage.getItem("gpe_sessao") || "null")?.id || ""; } catch (e) { return ""; } };

  // carrega a biblioteca do Supabase uma vez
  let _sb;
  function sb() {
    if (_sb) return _sb;
    const fontes = ["https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js", "https://unpkg.com/@supabase/supabase-js@2/dist/umd/supabase.js"];
    const carregar = (i) => new Promise((ok, falha) => {
      if (i >= fontes.length) return falha(erro("unavailable", "biblioteca do Supabase não carregou"));
      const s = document.createElement("script"); s.src = fontes[i];
      s.onload = () => window.supabase ? ok() : carregar(i + 1).then(ok, falha);
      s.onerror = () => carregar(i + 1).then(ok, falha);
      document.head.appendChild(s);
    });
    _sb = carregar(0).then(() => window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON, { auth: { persistSession: false }, realtime: { params: { eventsPerSecond: 5 } } }))
      .catch(e => { _sb = null; throw e; });
    return _sb;
  }
  // chamada de função do banco (ex.: gpe_uso = medição do espaço usado), só leitura
  window.GPE_RPC = async (fn, args) => { const c = await sb(); const r = await c.rpc(fn, args || {}); if (r.error) throw r.error; return r.data; };
  // 06/12/2026: só é "não permitido / dado inválido" quando o banco diz isso claramente; todo o resto
  // (rede, timeout, erro 5xx, banco ocupado) é temporário: vai para a fila e o app tenta de novo
  // (antes caía como "invalid_argument": a O.S não saía e o flush() apagava o envio da fila)
  const traduz = (e) => { const m = String(e?.message || e || "");
    if (/gerente|row-level|violates|permission|denied|invalid input|too long|syntax|duplicate key|constraint/i.test(m)) return erro("invalid_argument", m);
    return erro("unavailable", m); };

  /* ---------- db ---------- */
  const cache = {};            // col -> {docs:{id:dados}, pronto:Promise}
  const assinantes = new Set();
  // 07/12/2026: cada gravação avisava as telas comparando a coleção INTEIRA (JSON de milhares de lançamentos, 2x por gravação):
  // no celular isso levava segundos por endereço e o "Enviando…" da O.S travava. Agora conta só uma versão por coleção.
  const versao = {};
  function notificar(col) { versao[col] = (versao[col] || 0) + 1; for (const a of [...assinantes]) if (a.col === col) try { a.fn(); } catch (e) {} }
  let canal = null, canalOk = false, escondidoEm = 0, ultCarga = 0;
  /* AVISO AO VIVO LEVE (economia de disco do Supabase): em vez de o banco vigiar a tabela inteira
     (postgres_changes, que pesa no disco a cada gravação e para cada aparelho), quem grava avisa os outros
     aparelhos por "broadcast" só com {coleção, id}; quem recebe busca aquele único registro. */
  const pend = new Map(); let pendT = null;
  async function buscarUm(col, id) {
    const c = await sb(); const r = await c.from("documentos").select("dados").eq("colecao", col).eq("id", id).maybeSingle();
    if (r.error) return; if (!cache[col]) return;
    if (r.data) cache[col].docs[id] = r.data.dados; else delete cache[col].docs[id];
  }
  function agendar(col, id) { if (!cache[col]) return; pend.set(col + "\u0001" + id, [col, id]);
    clearTimeout(pendT); pendT = setTimeout(async () => { const L = [...pend.values()]; pend.clear(); const cols = new Set();
      for (const [cl, i] of L) { try { await buscarUm(cl, i); cols.add(cl); } catch (e) {} } cols.forEach(notificar); }, 400); }
  /* 06/12/2026: CONFERÊNCIA LEVE. Busca só o que mudou desde a última vez (pela coluna atualizado_em),
     para a O.S chegar ao fiscal mesmo quando o aviso ao vivo falha (antes só conferia a cada 20 min). */
  const marca = {};   // col -> maior atualizado_em já recebido (relógio do servidor)
  async function puxarNovos(col) {
    if (!cache[col] || !cache[col].pronto || !marca[col]) return;
    await cache[col].pronto;
    const c = await sb(); const desde = new Date(Date.parse(marca[col]) - 60000).toISOString();
    const { data, error } = await c.from("documentos").select("id,dados,atualizado_em")
      .eq("colecao", col).gt("atualizado_em", desde).order("atualizado_em").limit(500);
    if (error || !data || !data.length) return;
    let mudou = false;
    data.forEach(r => {
      if (JSON.stringify(cache[col].docs[r.id]) !== JSON.stringify(r.dados)) { cache[col].docs[r.id] = r.dados; mudou = true; }
      if (r.atualizado_em > marca[col]) marca[col] = r.atualizado_em;
    });
    if (mudou) notificar(col);
  }
  // O.S e lançamentos: confere a cada 45 s com o app aberto
  setInterval(() => { if (document.hidden || navigator.onLine === false) return; puxarNovos("lancamentos").catch(() => {}); }, 45000);
  async function tempoReal() {
    if (canal) return; const c = await sb();
    const ch = c.channel("gpe-sync", { config: { broadcast: { self: false, ack: false } } });
    canal = ch;
    ch.on("broadcast", { event: "mud" }, ({ payload }) => { const p = payload || {}; if (!p.col || !p.id || !cache[p.col]) return;
        if (p.del) { delete cache[p.col].docs[p.id]; notificar(p.col); } else agendar(p.col, p.id); })
      .subscribe((st) => {
        if (canal !== ch) return;   // aviso de um canal antigo: ignora
        if (st === "SUBSCRIBED") { canalOk = true; for (const col of Object.keys(cache)) puxarNovos(col).catch(() => {}); }
        if (st === "CHANNEL_ERROR" || st === "TIMED_OUT" || st === "CLOSED") {
          canalOk = false; canal = null; try { c.removeChannel(ch); } catch (e) {}   // remove o canal quebrado
          setTimeout(() => { recarregarTudo(); tempoReal().catch(() => {}); }, 15000); // e reconecta
        }
      });
  }
  // avisa os outros aparelhos; se o canal ao vivo deste celular estiver caído, avisa pela internet comum (REST)
  function avisar(col, id, del) {
    const payload = { col, id, del: !!del };
    sb().then(c => {
      if (canal && canalOk) return canal.send({ type: "broadcast", event: "mud", payload });
      const ch = c.channel("gpe-sync");
      const envio = ch.httpSend ? ch.httpSend("mud", payload) : ch.send({ type: "broadcast", event: "mud", payload });
      return Promise.resolve(envio).finally(() => { try { c.removeChannel(ch); } catch (e) {} });
    }).catch(() => {});
  }
  async function baixar(col) {
    const c = await sb(); const docs = {}; let de = 0;
    for (;;) {
      const { data, error } = await c.from("documentos").select("id,dados,atualizado_em").eq("colecao", col).range(de, de + 999);
      if (error) throw traduz(error);
      data.forEach(r => { docs[r.id] = r.dados; if (r.atualizado_em && (!marca[col] || r.atualizado_em > marca[col])) marca[col] = r.atualizado_em; });
      if (data.length < 1000) break; de += 1000;
    }
    return docs;
  }
  function colecao(col) {
    if (!cache[col]) { cache[col] = { docs: {}, pronto: null }; }
    if (!cache[col].pronto) cache[col].pronto = baixar(col).then(d => { cache[col].docs = d; cache[col].carregado = (cache[col].carregado || 0) + 1; tempoReal(); return d; }).catch(e => { cache[col].pronto = null; throw e; });
    return cache[col].pronto.then(() => cache[col].docs);
  }
  // ECONOMIA DE DADOS (cota de tráfego do Supabase): baixar TUDO de novo só quando precisa.
  // O aviso ao vivo (tempo real) já traz cada alteração; recarregar tudo só se ele cair ou se o app ficou muito tempo fechado.
  let recarregando = false;
  async function recarregarTudo(forcar) { if (recarregando) return; if (!forcar && Date.now() - ultCarga < 60000) return; recarregando = true; ultCarga = Date.now();
    try { for (const col of Object.keys(cache)) { cache[col].pronto = null; try { await colecao(col); notificar(col); } catch (e) {} } } finally { recarregando = false; } }
  document.addEventListener("visibilitychange", () => { if (document.hidden) { escondidoEm = Date.now(); return; }
    // voltou para o app (ex.: depois de tirar a foto): só recarrega se ficou fechado mais de 10 min ou se o aviso ao vivo caiu
    if (!canalOk || (escondidoEm && Date.now() - escondidoEm > 600000)) recarregarTudo(); escondidoEm = 0; tempoReal().catch(() => {});
    for (const col of Object.keys(cache)) puxarNovos(col).catch(() => {}); });
  // reserva: com o aviso ao vivo funcionando, confere tudo a cada 20 min; sem ele, a cada 5 min
  setInterval(() => { if (!document.hidden && navigator.onLine !== false && (!canalOk || Date.now() - ultCarga >= 1200000)) recarregarTudo(); }, 300000);
  addEventListener("online", () => recarregarTudo(true));

  const _clones = new WeakMap();
  const clonar = (d) => { if (d == null || typeof d !== "object") return d; let c = _clones.get(d); if (!c) { c = JSON.parse(JSON.stringify(d)); _clones.set(d, c); } return c; };
  const docSnap = (id, d, rapido) => ({ id, exists: d != null, data: () => (d == null ? undefined : rapido ? clonar(d) : JSON.parse(JSON.stringify(d))), metadata: {} });
  const OPS = { "==": (a, b) => a === b, "!=": (a, b) => a !== b, "<": (a, b) => a < b, "<=": (a, b) => a <= b, ">": (a, b) => a > b, ">=": (a, b) => a >= b, "in": (a, b) => Array.isArray(b) && b.includes(a), "array-contains": (a, b) => Array.isArray(a) && a.includes(b) };
  const campo = (o, f) => f.split(".").reduce((x, k) => (x == null ? undefined : x[k]), o);
  function aplicar(docs, q) {
    let arr = Object.entries(docs).map(([id, data]) => ({ id, data }));
    q.filtros.forEach(([f, op, v]) => { const fn = OPS[op]; arr = arr.filter(d => { const x = campo(d.data, f); return x !== undefined && fn && fn(x, v); }); });
    if (q.ordem) { const [f, dir] = q.ordem; arr.sort((a, b) => { const x = campo(a.data, f), y = campo(b.data, f); const r = x < y ? -1 : x > y ? 1 : 0; return dir === "desc" ? -r : r; }); }
    if (q.lim) arr = arr.slice(0, q.lim);
    const lista = arr.map(d => docSnap(d.id, d.data, true));
    return { docs: lista, size: lista.length, empty: !lista.length };
  }
  function assinar(col, fn, errCb) {
    const a = { col, fn: () => fn(cache[col].docs) }; assinantes.add(a);
    colecao(col).then(d => fn(d)).catch(e => errCb && errCb(e));
    return () => assinantes.delete(a);
  }
  function docRef(col, id) {
    return {
      id,
      async set(dados) {
        const c = await sb().catch(() => { throw erro("unavailable"); });
        const r = col === "cfg" ? await c.rpc("gpe_salvar_cfg", { p_id: id, p_dados: dados, p_sessao: sessaoId() })
                                : await c.from("documentos").upsert({ colecao: col, id, dados }, { onConflict: "colecao,id" });
        if (r.error) throw traduz(r.error);
        if (cache[col]) { cache[col].docs[id] = JSON.parse(JSON.stringify(dados)); notificar(col); }
        avisar(col, id, false);
      },
      // mescla campos (objetos aninhados se juntam; o resto substitui), como no Claude
      async update(parte) {
        const atual = (await this.get()).data();
        if (atual === undefined) throw erro("invalid_argument", "documento não existe");
        const mesclar = (a, b) => { const o = { ...a }; for (const [k, v] of Object.entries(b)) o[k] = (v && typeof v === "object" && !Array.isArray(v) && a && typeof a[k] === "object" && a[k] && !Array.isArray(a[k])) ? mesclar(a[k], v) : v; return o; };
        await this.set(mesclar(atual, parte));
      },
      async delete() {
        const c = await sb().catch(() => { throw erro("unavailable"); });
        const r = await c.from("documentos").delete().eq("colecao", col).eq("id", id);
        if (r.error) throw traduz(r.error);
        if (cache[col]) { delete cache[col].docs[id]; notificar(col); }
        avisar(col, id, true);
      },
      async get() {
        const c = await sb(); const r = await c.from("documentos").select("dados").eq("colecao", col).eq("id", id).maybeSingle();
        if (r.error) throw traduz(r.error); return docSnap(id, r.data ? r.data.dados : null);
      },
      onSnapshot(cb, errCb) { let ult; return assinar(col, (docs) => { const d = docs[id] ?? null, s = JSON.stringify(d); if (s !== ult) { ult = s; cb(docSnap(id, d)); } }, errCb); }
    };
  }
  function consulta(col, q) {
    return {
      where: (f, op, v) => consulta(col, { ...q, filtros: [...q.filtros, [f, op, v]] }),
      orderBy: (f, dir) => consulta(col, { ...q, ordem: [f, dir || "asc"] }),
      limit: (n) => consulta(col, { ...q, lim: n }),
      doc: (id) => docRef(col, id || novoId()),
      async get() { return aplicar(await colecao(col), q); },
      onSnapshot(cb, errCb) { let ult = ""; return assinar(col, (docs) => { const v = (versao[col] || 0) + ":" + (cache[col].carregado || 0); if (v === ult) return; ult = v; cb(aplicar(docs, q)); }, errCb); }
    };
  }
  const db = { collection: (col) => consulta(col, { filtros: [], ordem: null, lim: 0 }), doc: (p) => { const [col, id] = String(p).split("/"); return docRef(col, id); } };

  /* ---------- assets: bucket "midia" (servido em /_blob/<id> pelo redirecionamento do netlify.toml) ---------- */
  const assets = {
    async upload(blob, opt) {
      const tipo = ((opt && opt.type) || blob.type || "").split(";")[0];
      if (blob.size > 50 * 1024 * 1024) throw erro("too_large");
      const id = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, "0")).join("");
      let c; try { c = await sb(); } catch (e) { throw erro("store_unavailable"); }
      const r = await c.storage.from("midia").upload(id, blob, { contentType: tipo, upsert: false });
      if (r.error) throw erro(/mime|type/i.test(r.error.message) ? "unsupported_type" : /size|large/i.test(r.error.message) ? "too_large" : "upstream_error", r.error.message);
      return { id, url: window.GPE_BLOB_URL(id), sizeBytes: blob.size, contentType: tipo };
    },
    async list() { return { assets: [], usage: { files: 0, bytes: 0, maxFiles: 0, maxBytes: 0 } }; },
    async delete() { return { deleted: false }; }
  };

  /* ---------- downloads ---------- */
  const downloads = { async save({ filename, data }) { const u = URL.createObjectURL(data instanceof Blob ? data : new Blob([data])); const a = document.createElement("a"); a.href = u; a.download = filename || "arquivo"; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); } };

  /* ---------- user ---------- */
  const ehGerente = () => { try { const p = JSON.parse(localStorage.getItem("gpe_sessao") || "null")?.perfil; return p === "gerencia" || p === "admin"; } catch (e) { return false; } };
  const user = {
    async id() { let i = localStorage.getItem("gpe_aparelho"); if (!i) { i = "u_" + novoId(); localStorage.setItem("gpe_aparelho", i); } return i; },
    async isOwner() { return ehGerente(); }, async canEdit() { return ehGerente(); }, async can() { return true; },
    async me() { return { id: await user.id(), name: "" }; }, async profiles() { return {}; }
  };

  const mapa = { db, assets, downloads, user };
  // ao abrir: confere a ligação com o Supabase e deixa o motivo do erro para a tela de login mostrar
  async function conferir() {
    let c; try { c = await sb(); } catch (e) { window.GPE_ERRO_BANCO = "Não foi possível baixar a biblioteca do Supabase (internet bloqueada ou fora do ar). Tente de novo em outra rede."; console.error("GPE:", e); return false; }
    try {
      const r = await c.from("documentos").select("id").eq("colecao", "cfg").limit(1);
      if (r.error) { window.GPE_ERRO_BANCO = "O Supabase recusou a conexão: " + r.error.message + ". Confira a chave (anon/publishable) no camada-gpe.js e se o script GPE_SUPABASE.sql foi rodado."; console.error("GPE:", r.error); return false; }
      if (!r.data.length) { window.GPE_ERRO_BANCO = "O banco do Supabase está vazio: rode o script GPE_SUPABASE.sql no SQL Editor."; return false; }
      return true;
    } catch (e) { window.GPE_ERRO_BANCO = "Sem conexão com o Supabase: " + (e.message || e); console.error("GPE:", e); return false; }
  }
  let _ok;
  window.claude = { use: async (nome) => { if (nome === "db") { _ok = _ok || conferir(); if (!(await _ok)) { _ok = null; return null; } } return mapa[nome] || null; } };
})();

/* 06/12/2026 – AJUSTES NO APP PRINCIPAL (index.html), aplicados depois que ele carrega:
   1) todosGlobal com cache: cada redesenho de tela chamava todosGlobal() 120 a 185 vezes
      (≈3,5 s por redesenho no computador); com o cache ≈0,4 s, com a mesma lista.
   2) se a gravação da O.S caiu na fila do celular, tenta mandar de novo na hora (1,5 s e 4 s).
   3) não diz "enviada ao fiscal" quando a O.S ficou guardada no celular sem chegar ao banco. */
(function () {
  if (!window.GPE_NETLIFY) return;
  function aplicar() {
    if (typeof window.todosGlobal !== "function" || typeof window.saveDoc !== "function" || typeof window.toast !== "function") return false;

    const tgOrig = window.todosGlobal; let C = null;
    window.todosGlobal = function (incHist) {
      const f = (typeof fila !== "undefined" && fila.all) ? fila.all().length : 0;
      if (C && C.r === registros && C.n === registros.length && C.f === f && C.h === !!incHist) return C.v.slice();
      const v = tgOrig(incHist); C = { r: registros, n: registros.length, f, h: !!incHist, v };
      setTimeout(() => { C = null; }, 0);   // vale só até o fim desta tarefa: sempre dado atualizado
      return v.slice();
    };

    const sdOrig = window.saveDoc;
    window.saveDoc = async function (id, body) {
      let r = await sdOrig(id, body);
      if (r === "fila" && navigator.onLine !== false && typeof flush === "function") {
        for (const ms of [1500, 4000]) {
          await new Promise(s => setTimeout(s, ms));
          try { await flush(); } catch (e) {}
          if (!fila.all().some(x => x.id === id)) { r = "ok"; break; }
        }
      }
      if (r === "fila") window.__gpeUltFila = Date.now();
      return r;
    };

    // 07/12/2026: o que ficou na fila do celular (ex.: O.S) é reenviado sozinho a cada 30 s, sem precisar tocar em nada
    setInterval(() => { try { if (navigator.onLine !== false && typeof fila !== "undefined" && fila.all().length && typeof flush === "function") flush(); } catch (e) {} }, 30000);
    const toOrig = window.toast;
    window.toast = function (msg, ms) {
      if (window.__gpeUltFila && Date.now() - window.__gpeUltFila < 5000 && /O\.S/.test(String(msg)) && /enviad|registrad|iniciad/i.test(String(msg))) {
        window.__gpeUltFila = 0;
        return toOrig.call(this, "⚠ Sem conexão com o banco agora: a O.S ficou guardada NESTE celular e o fiscal ainda NÃO recebeu. " +
          "Ela será enviada sozinha quando a internet voltar — mantenha o app aberto.", Math.max(9000, ms || 0));
      }
      return toOrig.apply(this, arguments);
    };
    return true;
  }
  let n = 0;
  const tentar = () => { if (!aplicar() && ++n < 60) setTimeout(tentar, 500); };
  if (document.readyState === "complete") tentar(); else window.addEventListener("load", tentar);
})();
