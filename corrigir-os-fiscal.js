// Correção: O.S enviada pelo supervisor a um fiscal (Recebidos da vistoria) ia para o fiscal
// que já estava com a O.S da equipe naquele dia. Agora, se o fiscal escolhido for outro,
// a O.S sai separada, no nome dele, e só ele recebe (nunca os dois fiscais). Numeração continua sem repetir.
// Uso: node corrigir-os-fiscal.js index.html
const fs = require("fs");
const arq = process.argv[2] || "index.html";
let s = fs.readFileSync(arq, "utf8");
const E = [
 // 1) grupo da O.S do dia separa o serviço mandado a um fiscal diferente do que está com a O.S da equipe
 ['const k=r.supervisao+"|"+(r.equipe||"")+(r.data!==diaOS(r.supervisao)?"|"+r.data:"");',
  'const k=r.supervisao+"|"+(r.equipe||"")+(r.osFis?"|f:"+r.osFis:"")+(r.data!==diaOS(r.supervisao)?"|"+r.data:"");'],
 // 2) próxima sequência livre do nº da O.S (as duas O.S da mesma equipe não repetem número)
 ['const osNumSeq=(base,i)=>',
  'const osSeqLivre=(base,n)=>{ let m=0; try{ todosGlobal().forEach(x=>{ const t=String(x&&x.osDia&&x.osDia.num||""); if(t.startsWith(base+"-")){ const q=parseInt(t.slice(base.length+1),10); if(q>m) m=q; } }); }catch(e){} return Math.max(m,n||0); };\nconst osNumSeq=(base,i)=>'],
 ['for(const [i,r] of RS.entries()){ const o1={...os,num:osNumSeq(os.num,i+1)};',
  'const seq0=osSeqLivre(os.num,0); for(const [i,r] of RS.entries()){ const o1={...os,num:osNumSeq(os.num,seq0+i+1)};'],
 ['let seq=g.rs.filter(r=>r.osDia).length;',
  'let seq=osSeqLivre(base,g.rs.filter(r=>r.osDia).length);'],
 // 3) Enviar O.S (Recebidos da vistoria): se a O.S da equipe hoje está com outro fiscal, marca o serviço para o fiscal escolhido
 ['if(f) upd.fiscalEsc={id:f.id,nome:f.nome,em:new Date().toISOString(),por:sessao.nome||""};',
  'if(f) upd.fiscalEsc={id:f.id,nome:f.nome,em:new Date().toISOString(),por:sessao.nome||""};\n  { const gT=osDiaGrupos().find(x=>x.sup===upd.supervisao&&x.eq===(upd.equipe||"")&&x.os&&!/\\|f:/.test(x.k)&&(!x.dia||x.dia===upd.data)), oT=gT&&gT.os; if(oT&&(sem?!oT.semFiscal:!(oT.fiscal&&oT.fiscal.id===f.id))) upd.osFis=sem?"__sem":f.id; else delete upd.osFis; }'],
 // 4) o fiscal só vê as O.S que estão no nome DELE (endereço por endereço), nunca a O.S inteira da equipe
 //    nem endereços ainda não enviados: uma O.S nunca aparece para dois fiscais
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
