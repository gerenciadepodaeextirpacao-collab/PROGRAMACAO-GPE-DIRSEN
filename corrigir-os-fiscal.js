// Correção GPE Gestão – O.S vai só para o fiscal que o supervisor escolheu.
// • Fiscal reserva (sem equipe, ex.: ALCIDES): no "Recebidos da vistoria" o supervisor escolhe em qual
//   equipe ele vai trabalhar hoje; a O.S dessa equipe passa toda para ele e sai do app do titular.
// • Se a O.S da equipe já foi enviada a outro fiscal, ela é transferida para o escolhido (só ele recebe).
// • O fiscal só vê as O.S que estão no nome dele (nunca a O.S de outro fiscal da mesma equipe).
// Uso: node corrigir-os-fiscal.js index.html
const fs = require("fs");
const arq = process.argv[2] || "index.html";
let s = fs.readFileSync(arq, "utf8");
const E = [
['if(f&&f.equipe) upd.equipe=f.equipe;',
 'if(f&&f.equipe) upd.equipe=f.equipe; else if(f){ const q=card&&card.querySelector("[data-vreq]"); if(q&&q.value) upd.equipe=q.value; }'],
['data-vrenv="${esc(r.id)}" style="min-height:48px">📤 Enviar O.S</button></div>',
 'data-vrenv="${esc(r.id)}" style="min-height:48px">📤 Enviar O.S</button></div>${(()=>{ const EQS=[...new Set([...F.filter(x=>x.equipe).map(x=>x.equipe),r.equipe].filter(Boolean))].sort(), atF=F.find(x=>x.id===at); if(!EQS.length) return ""; return `<label data-vreqbox style="display:${atF&&!atF.equipe?"grid":"none"};gap:4px"><small><b>Fiscal reserva:</b> em qual equipe ele vai trabalhar hoje? A O.S dessa equipe passa toda para ele (sai do app do titular).</small><select data-vreq style="min-height:44px;min-width:0">${EQS.map(q=>{ const t=F.find(x=>x.equipe===q); return `<option value="${esc(q)}" ${q===(r.equipe||"")?"selected":""}>${esc(q)}${t?" · no lugar de "+esc(t.nome):""}</option>`; }).join("")}</select></label>`; })()}'],
['b.disabled=true; b.textContent="Enviando…"; let ok=true;',
 'b.disabled=true; b.textContent="Enviando…"; let ok=true;\n  // fiscal escolhido pelo supervisor (ex.: fiscal reserva no lugar do titular): a O.S da equipe passa toda para ele, só ele recebe\n  { const ult=g.novos.filter(r=>r.fiscalEsc&&r.fiscalEsc.id).sort((a,c)=>String(a.fiscalEsc.em||"").localeCompare(String(c.fiscalEsc.em||""))).pop(), fe=ult&&ult.fiscalEsc, desde=(g.os.fiscalTroca&&g.os.fiscalTroca.em)||g.os.em||"";\n    if(fe&&!g.os.fim&&String(fe.em||"")>desde&&(g.os.semFiscal||!(g.os.fiscal&&g.os.fiscal.id===fe.id))){ const em=new Date().toISOString(), patch={fiscal:{id:fe.id,nome:fe.nome},recebida:null,semFiscal:null,fiscalTroca:{de:g.os.semFiscal?"supervisor (sem fiscal)":(g.os.fiscal&&g.os.fiscal.nome)||"",deId:(g.os.fiscal&&g.os.fiscal.id)||"",em,por:sessao.nome||""}};\n      const gE={...g,rs:g.rs.filter(r=>r.osDia&&!r.osDia.fim)}; if(gE.rs.length&&!(await fisOsAtualiza(gE,patch,`Fiscal ${fe.nome} assumiu a O.S da equipe ${g.eq||""} no lugar de ${patch.fiscalTroca.de||"—"}`))){ b.disabled=false; b.textContent="📤 Incluir na O.S e enviar ao fiscal"; return; } g.os={...g.os,...patch}; } }'],
['function renderInicio(){ renderInicio0();',
 'document.addEventListener("change",e=>{ const s=e.target.closest("[data-vrfis]"); if(!s) return; const card=s.closest("[data-vrcard]"), r=card&&todosGlobal().find(x=>x.id===card.dataset.vrcard), f=r&&fiscaisSup(r.supervisao).find(x=>x.id===s.value), bx=card&&card.querySelector("[data-vreqbox]"); if(bx) bx.style.display=f&&!f.equipe?"grid":"none"; });\nfunction renderInicio(){ renderInicio0();'],
['L=L.filter(g=>!!g.os&&osDoFiscal({osDia:g.os,equipe:g.eq},me));',
 'L=L.map(g=>{ const rs=g.rs.filter(r=>r.osDia&&osDoFiscal(r,me)); return rs.length?{...g,rs,os:rs[0].osDia,novos:[]}:null; }).filter(Boolean);'],
];
for (const [a, b] of E) {
  const n = s.split(a).length - 1;
  if (n !== 1) { console.error("Trecho não encontrado (ou repetido " + n + "x): " + a.slice(0, 70)); process.exit(1); }
  s = s.replace(a, () => b);
}
fs.writeFileSync(arq, s);
console.log("OK: correção aplicada em " + arq);
