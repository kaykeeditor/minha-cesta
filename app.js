const VERSAO = '1.10', CHAVE = 'minha-cesta', $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const VAZIO = { mercado: '', limite: 0, ordem: L.ordemCerta(), setores: {}, lista: [], carrinho: [], extra: 0, compras: [] };
let carregou = true, S = VAZIO, aba = 'inicio', desenhada, novoItem, totalVisto = {}, aviso, acoes = {}, parar = () => {}, vez = 0;
try { const t = localStorage.getItem(CHAVE); if (t) S = L.lerCopia(t); }
catch { carregou = false; localStorage.setItem(CHAVE + '-com-erro', localStorage.getItem(CHAVE)); }

const salvar = () => { try { localStorage.setItem(CHAVE, JSON.stringify(S)); } catch { avisar('Não consegui salvar: a memória do app está cheia.'); } };
const guardar = () => { salvar(); desenhar(); if (S.comp) logo(); };
const avisar = t => {
  const a = $('#aviso'); a.textContent = t; a.className = 'ver';
  if (a.showPopover) { if (a.matches(':popover-open')) a.hidePopover(); a.showPopover(); } // fica acima da folha aberta
  clearTimeout(aviso); aviso = setTimeout(() => { a.className = ''; if (a.hidePopover) a.hidePopover(); }, 3500);
};
const dia = d => new Date(d).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' });
const quantia = q => q.toLocaleString('pt-BR', { maximumFractionDigits: 3 });
const conta = i => `${quantia(i.qtd)} × ${L.reais(i.preco)}${i.leve ? `, leve ${i.leve} e pague ${i.pague}` : ''}`;
const emReais = c => (c / 100).toFixed(2).replace('.', ',');
const mercados = () => [...new Map(S.compras.map(c => [L.limpo(c.mercado), c.mercado])).values()];

// ---- fotos das etiquetas: no IndexedDB, porque o localStorage é pequeno demais
const fotos = (modo, fazer) => new Promise((ok, erro) => {
  const a = indexedDB.open('minha-cesta-fotos', 1);
  a.onupgradeneeded = () => a.result.createObjectStore('fotos');
  a.onerror = () => erro(a.error);
  a.onsuccess = () => {
    const t = a.result.transaction('fotos', modo), r = fazer(t.objectStore('fotos'));
    t.oncomplete = () => { a.result.close(); ok(r.result); };
    t.onerror = t.onabort = () => { a.result.close(); erro(t.error); };
  };
});
async function limparFotos() {
  const recente = Date.now() - 60 * 864e5;
  const usadas = new Set([...S.carrinho, ...S.compras.filter(c => c.data > recente).flatMap(c => c.itens)].map(i => i.foto));
  for (const k of await fotos('readonly', o => o.getAllKeys())) if (!usadas.has(k)) await fotos('readwrite', o => o.delete(k));
}
// Se os dados não carregaram, não dá para saber quais fotos ainda são usadas.
if (carregou) limparFotos().catch(() => {});
const mostrarFoto = (lugar, blob, mini) => {
  const im = new Image(); im.alt = 'Foto da etiqueta'; im.className = 'foto';
  im.onload = im.onerror = () => URL.revokeObjectURL(im.src);
  im.src = URL.createObjectURL(blob);
  if (!mini) return lugar.replaceChildren(im);
  const q = document.createElement('button'); q.type = 'button'; q.className = 'quadro'; q.ariaLabel = 'Ver a foto maior';
  q.onclick = () => q.classList.toggle('grande'); q.append(im); lugar.replaceChildren(q);
};
// Miniaturas do carrinho: pequenas de verdade, para não pesar com muitas fotos.
const minis = new Map();
const miniatura = id => {
  if (!minis.has(id)) minis.set(id, fotos('readonly', o => o.get(id)).then(async b => {
    const m = await createImageBitmap(b), c = document.createElement('canvas'), l = Math.min(m.width, m.height); c.width = c.height = 144;
    c.getContext('2d').drawImage(m, (m.width - l) / 2, (m.height - l) / 2, l, l, 0, 0, 144, 144); m.close(); return c.toDataURL('image/jpeg', .7);
  }));
  return minis.get(id);
};

// ---- leitura da etiqueta: outro processo (leitor.js) acha o texto, tudo no aparelho
let leitorTexto;
const lerTexto = img => new Promise((ok, erro) => {
  leitorTexto ||= new Worker('leitor.js', { type: 'module' });
  const w = leitorTexto, id = crypto.randomUUID(), falha = e => { if (leitorTexto === w) leitorTexto = null; w.terminate(); erro(e); };
  const demora = setTimeout(() => falha(Error('demorou')), 120000); // a primeira vez baixa o leitor
  w.addEventListener('error', e => { clearTimeout(demora); falha(Error(e.message || 'leitor')); }, { once: true });
  w.addEventListener('message', function ouvir(e) {
    if (e.data.id !== id) return;
    clearTimeout(demora); w.removeEventListener('message', ouvir);
    if (e.data.erro) falha(Error(e.data.erro)); else ok(e.data.linhas);
  });
  w.postMessage({ id, img }, [img]);
});
async function lerEtiqueta(foto) {
  const img = await createImageBitmap(foto), c = document.createElement('canvas');
  c.width = img.width; c.height = img.height; c.getContext('2d').drawImage(img, 0, 0);
  const r = L.etiqueta(await lerTexto(img));
  try {
    const { BrowserMultiFormatReader: Leitor, BarcodeFormat: F } = ZXingBrowser, z = new Leitor(); z.possibleFormats = [F.EAN_13, F.EAN_8, F.UPC_A];
    const e = z.decodeFromCanvas(c).getText(); if (L.eanCerto(e)) r.ean = e;
  } catch { /* sem código de barras legível na foto */ }
  return r;
}
const tirarFoto = v => new Promise(ok => {
  // Só a parte que aparece na tela: a imagem da câmera é mais alta que o quadro.
  const c = document.createElement('canvas'), W = v.videoWidth, H = v.videoHeight, f = v.clientWidth / v.clientHeight || W / H;
  c.width = Math.min(W, H * f); c.height = Math.min(H, W / f); c.getContext('2d').drawImage(v, (c.width - W) / 2, (c.height - H) / 2);
  c.toBlob(ok, 'image/jpeg', .85);
});

// ---- folha que sobe de baixo
const folha = $('#folha');
const fechar = () => { if (folha.open) folha.close(); };
folha.addEventListener('close', () => { vez++; parar(); parar = () => {}; });
function abrir(html, aoEnviar) {
  parar(); parar = () => {}; vez++;
  folha.innerHTML = `<form>${html}<div class="par"><button type="button" data-a="fechar">Voltar</button>${aoEnviar ? '<button class="forte">Salvar</button>' : ''}</div></form>`;
  folha.firstChild.onsubmit = e => { e.preventDefault(); if (aoEnviar) aoEnviar(e.target.elements); };
  if (!folha.open) folha.showModal();
  folha.focus(); // senão o teclado sobe sozinho e tapa a câmera
}
window.voltar = () => {
  if (folha.open) { fechar(); return true; }
  if (aba !== 'inicio') { aba = 'inicio'; desenhar(); return true; }
  return false;
};

// ---- telas
const comparar = i => {
  const h = L.historico(S.compras, i)[0];
  if (!h) return '<small>Primeira vez que você anota este preço</small>';
  const d = i.preco - h.preco, onde = `${L.reais(h.preco)} em ${dia(h.data)}, ${esc(h.mercado)}`;
  if (!d) return `<small>Mesmo preço da última vez (${onde})</small>`;
  return `<small class="${d > 0 ? 'sobe' : 'desce'}">${L.reais(Math.abs(d))} mais ${d > 0 ? 'caro' : 'barato'} que ${onde}</small>`;
};
const linhaLista = ({ i, n }) => `<li class="${i.ok ? 'ok' : ''}"><input type="checkbox" data-a="marcar" data-n="${n}" aria-label="Já peguei ${esc(i.nome)}" ${i.ok ? 'checked' : ''}>
        <button class="nome" data-a="pegar" data-n="${n}">${esc(i.nome)}<small>${i.ok ? 'Já peguei' : 'Toque para anotar o preço'}</small></button>
        <button class="link" data-a="tirar" data-n="${n}" aria-label="Tirar ${esc(i.nome)}">Tirar</button></li>`;
// Quem está na lista agora: bolinha verde com os dois conectados, amarela sozinho, vermelha sem internet.
const estado = () => {
  const n = L.conectados(sinais, Date.now());
  return contato !== 'certo' ? [contato, ESTADO[contato]] : n ? ['certo', `${n + 1} aparelhos conectados agora`] : ['ligando', 'Só este aparelho conectado agora'];
};
const ligacao = () => { if (!S.comp) return ''; const [cor, t] = estado(); return `<button class="junta" data-a="gente"><i class="${cor}"></i>Lista compartilhada<small id="contato">${t}</small></button>`; };
const vista = () => JSON.stringify([L.somarJuntos(0, S.comp, Date.now()), L.conectados(sinais, Date.now())]);
const somados = () => L.somarJuntos(L.total(S.carrinho), S.comp, Date.now());
const partes = j => `Você ${L.reais(j.meu)}${j.outros.map((v, n) => ` + ${j.outros.length > 1 ? `aparelho ${n + 2}` : 'outro aparelho'} ${L.reais(v)}`).join('')}`;
const juntos = () => { const j = somados(); return j ? `<div class="juntos"><span>Carrinho de vocês juntos</span><b>${L.reais(j.soma)}</b><small>${partes(j)}</small></div>` : ''; };
const telas = {
  lista() {
    const falta = S.lista.filter(i => !i.ok), pegos = S.lista.map((i, n) => ({ i, n })).filter(x => x.i.ok), est = L.estimar(S.compras, falta), onde = L.listaPorMercado(S.compras, falta);
    const acaba = L.acabando(S.compras, Date.now()).filter(p => !S.lista.some(i => L.mesmo(i, p)));
    return `<h1>Lista de compras</h1>
      ${ligacao()}${juntos()}
      <form id="novo" class="junto"><input name="nome" maxlength="120" aria-label="Item para a lista" placeholder="Ex.: arroz, café, sabão" autocomplete="off" required><button class="forte">Pôr</button></form>
      ${S.lista.length ? `${S.ordem.map(s => [s, S.lista.map((i, n) => ({ i, n })).filter(x => !x.i.ok && L.setor(x.i.nome, S.setores) === s)]).filter(([, xs]) => xs.length).map(([s, xs]) => `<h2>${s}</h2><ul>${xs.map(linhaLista).join('')}</ul>`).join('')}
      ${pegos.length ? `<details><summary>Já peguei (${pegos.length})</summary><ul>${pegos.map(linhaLista).join('')}</ul><div class="par"><button data-a="limparPegos">Tirar da lista o que já peguei</button></div></details>` : ''}
      ${falta.length > est.sem ? `<p class="estima">Pelos seus últimos preços, o que falta dá <b>${L.reais(est.soma)}</b>${est.sem ? `, sem contar ${est.sem} ${est.sem === 1 ? 'item' : 'itens'} sem preço` : ''}.</p>` : ''}
      <div class="par"><button data-a="ordenar">Ordem dos setores</button><button data-a="mandarLista">Mandar a lista</button></div>` : '<p class="vazio">A lista está vazia. Escreva o que falta em casa.</p>'}
      ${S.comp ? '' : '<div class="par"><button data-a="gente">Compartilhar com alguém</button></div>'}
      ${acaba.length ? `<h2>Talvez esteja acabando</h2><ul>${acaba.map(p => `<li><span class="nome">${esc(p.nome)}</span><button data-a="repor" data-nome="${esc(p.nome)}" data-ean="${p.ean}">Pôr na lista</button></li>`).join('')}</ul>` : ''}
      ${onde.length ? `<h2>Quanto a lista daria</h2><p>Pelos últimos preços que você pagou.</p><ul>${onde.map(m => `<li><span class="nome">${esc(m.mercado)}<small>${m.itens} de ${falta.length} itens com preço</small></span><b>${L.reais(m.soma)}</b></li>`).join('')}</ul>` : ''}`;
  },
  carrinho() {
    const j = somados(), t = j ? j.soma : L.total(S.carrinho), passou = S.limite && t > S.limite, tem = S.lista.length, pegos = S.lista.filter(i => i.ok).length;
    return `<h1>Carrinho</h1>
      <div class="visor ${passou ? 'passou' : ''}"><p>${j ? 'Vocês juntos' : esc(S.mercado || 'Mercado não escolhido')}</p><div class="total">${L.reais(t)}</div>${j ? `<p class="partes">${partes(j)}</p>` : ''}
      ${S.limite ? `<p>${passou ? `Passou ${L.reais(t - S.limite)} do limite` : `Ainda cabem ${L.reais(S.limite - t)}`}</p><progress max="${S.limite}" value="${Math.min(t, S.limite)}" aria-label="Uso do limite"></progress>` : ''}</div>${ligacao()}
      <div class="par"><button class="forte" data-a="ler">Ler código</button><button data-a="digitar">Digitar item</button></div>
      <div class="par"><button data-a="ajustar">Mercado e limite</button><button data-a="compensa">Qual compensa?</button></div>
      ${tem ? `<button class="rumo" data-aba="lista">${pegos === tem ? 'Você pegou tudo da lista' : `Da lista, ${tem - pegos === 1 ? 'falta 1 item' : `faltam ${tem - pegos} itens`}`}<progress max="${tem}" value="${pegos}" aria-label="Itens da lista já pegos"></progress></button>` : ''}
      ${S.carrinho.length ? `<ul>${S.carrinho.map((i, n) => `<li>${i.foto ? `<img class="mini" alt="" data-foto="${i.foto}" data-a="editar" data-n="${n}">` : ''}<button class="nome" data-a="editar" data-n="${n}">${esc(i.nome)}<small>${conta(i)}</small>${comparar(i)}</button><b>${L.reais(L.total([i]))}</b></li>`).join('')}</ul>
      <div class="par"><button class="forte" data-a="fecharCompra">Fechar a compra</button></div>` : '<p class="vazio">Leia o código do primeiro produto ou digite o nome dele.</p>'}`;
  },
  precos() {
    const ps = L.produtos(S.compras).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    const al = L.altas(S.compras).slice(0, 5);
    return `<h1>Preços que você pagou</h1>${al.length ? `<h2>O que mais subiu</h2><ul>${al.map(p => `<li><button class="nome" data-a="verPreco" data-nome="${esc(p.nome)}" data-ean="${p.ean}">${esc(p.nome)}<small>De ${L.reais(p.velho.preco)} para ${L.reais(p.novo.preco)}</small></button><b class="sobe">+${Math.max(1, Math.round(p.sobe * 100))}%</b></li>`).join('')}</ul><h2>Todos os produtos</h2>` : ''}${ps.length ? `<input type="search" id="busca" aria-label="Procurar produto" placeholder="Procurar produto">
      <ul>${ps.map(p => { const m = L.porMercado(S.compras, p)[0]; return `<li data-busca="${esc(L.limpo(p.nome))}"><button class="nome" data-a="verPreco" data-nome="${esc(p.nome)}" data-ean="${p.ean}">${esc(p.nome)}<small>Mais barato: ${esc(m.mercado)}, ${dia(m.data)}</small></button><b>${L.reais(m.preco)}</b></li>`; }).join('')}</ul>` : '<p class="vazio">Os preços aparecem aqui depois da primeira compra fechada.</p>'}`;
  },
  inicio() {
    const h = new Date(), ant = new Date(h.getFullYear(), h.getMonth() - 1, 1);
    const pago = c => c.cupom || L.total(c.itens), soma = cs => cs.reduce((t, c) => t + pago(c), 0);
    const cs = L.doMes(S.compras, h.getFullYear(), h.getMonth());
    const antes = soma(L.doMes(S.compras, ant.getFullYear(), ant.getMonth()));
    const falta = S.lista.filter(i => !i.ok).length, n = S.carrinho.length;
    const meses = new Map();
    S.compras.map((c, k) => ({ c, n: k })).sort((a, b) => b.c.data - a.c.data).forEach(x => {
      const m = new Date(x.c.data).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
      meses.set(m, [...(meses.get(m) || []), x]);
    });
    return `<h1>Minha Cesta</h1>
      <div class="visor"><p>Gastos de ${h.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</p><div class="total">${L.reais(soma(cs))}</div><p>${cs.length} ${cs.length === 1 ? 'compra' : 'compras'}. No mês passado inteiro: ${L.reais(antes)}</p></div>
      ${'standalone' in navigator && !navigator.standalone ? '<div class="dica"><b>Pôr na tela do iPhone</b><p>No Safari, toque em Compartilhar e depois em Adicionar à Tela de Início. Faça isso antes de anotar as compras, porque o app instalado guarda os dados separados do Safari.</p></div>' : ''}
      <div class="par atalhos"><button data-aba="lista"><b>${falta}</b>${falta === 1 ? 'item falta' : 'itens faltam'} na lista</button><button data-aba="carrinho"><b>${n}</b>${n === 1 ? 'item' : 'itens'} no carrinho</button></div>
      ${n ? `<div class="par"><button class="forte" data-aba="carrinho">Continuar a compra: ${L.reais(L.total(S.carrinho))}</button></div>` : ''}
      <h2>Compras guardadas</h2>
      ${S.compras.length ? [...meses].map(([m, xs]) => `<p class="mes"><span>${m}</span><span>${L.reais(soma(xs.map(x => x.c)))}</span></p><ul>${xs.map(({ c, n }) => `<li><button class="nome" data-a="verCompra" data-n="${n}">${esc(c.mercado)}<small>${dia(c.data)}, ${c.itens.length} ${c.itens.length === 1 ? 'item' : 'itens'}</small></button><b>${L.reais(pago(c))}</b></li>`).join('')}</ul>`).join('') : '<p class="vazio">Nenhuma compra fechada ainda.</p>'}
      <h2>Cópia de segurança</h2><p>Tudo fica só neste aparelho. Guarde uma cópia antes de trocar de celular. As fotos das etiquetas não entram na cópia e somem depois de 60 dias.</p>
      <div class="par"><button data-a="salvarCopia">Salvar cópia</button><button data-a="abrirCopia">Abrir cópia</button></div><input type="file" id="arquivo" accept=".json,application/json" hidden><p class="versao">Versão ${VERSAO}</p>`;
  }
};
// O total corre do valor antigo até o novo.
function contar(el) {
  if (!el) return;
  const fim = el.textContent, v = aba === 'carrinho' ? somados()?.soma ?? L.total(S.carrinho) : L.centavos(fim) || 0, de = totalVisto[aba] ?? v, t0 = performance.now();
  totalVisto[aba] = v;
  if (de === v || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const passo = t => {
    if (!el.isConnected) return;
    const k = Math.min(1, Math.max(0, t - t0) / 450);
    el.textContent = k < 1 ? L.reais(Math.round(de + (v - de) * (1 - (1 - k) ** 3))) : fim;
    if (k < 1) requestAnimationFrame(passo);
  };
  requestAnimationFrame(passo);
}
function desenhar() {
  const tela = $('#tela'), nomes = ['inicio', 'lista', 'carrinho', 'precos'], mudou = aba !== desenhada;
  if (mudou) { tela.className = ''; void tela.offsetWidth; } // reinicia a animação de entrada
  tela.innerHTML = telas[aba]();
  if (mudou) tela.className = nomes.indexOf(aba) < nomes.indexOf(desenhada) ? 'entra volta' : 'entra';
  else if (novoItem) for (const l of tela.querySelectorAll('li')) if (l.querySelector('.nome')?.firstChild.textContent === novoItem) l.classList.add('chegou');
  desenhada = aba; novoItem = null;
  for (const im of tela.querySelectorAll('img[data-foto]')) miniatura(im.dataset.foto).then(u => { im.src = u; }, () => im.remove());
  const q = $('#quantos'); q.textContent = S.carrinho.length || ''; q.ariaLabel = S.carrinho.length ? `${S.carrinho.length} no carrinho` : '';
  $('#abas').style.setProperty('--n', [0, 1, 3, 4][nomes.indexOf(aba)]);
  contar(tela.querySelector('.total'));
  for (const b of document.querySelectorAll('#abas [data-aba]')) b.dataset.aba === aba ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
}

// ---- folhas
function item(i, n) {
  const novo = n === undefined; let mexeu = false, foto, ean = i.ean || '', escolheu = !!i.daLista, posto = novo ? null : S.carrinho[n], marcado, idFoto = i.foto, guardada;
  const faltam = novo ? S.lista.filter(p => !p.ok || p === i.daLista) : [];
  abrir(`<h2>${novo ? 'Pôr no carrinho' : 'Mudar item'}</h2>${i.ean ? `<p>Código ${i.ean}</p>` : ''}
    <label>Produto<input name="nome" maxlength="120" value="${esc(i.nome || '')}" autocomplete="off" required></label>
    ${faltam.length ? `<label>Item da sua lista<select name="lista"><option value="">Não está na lista</option>${faltam.map((p, k) => `<option value="${k}" ${p === i.daLista ? 'selected' : ''}>${esc(p.nome)}</option>`).join('')}</select></label>` : ''}
    <div class="par"><label>Preço (R$)<input name="preco" inputmode="decimal" value="${i.preco ? emReais(i.preco) : ''}" required></label>
    <label>Quantidade ou kg<input name="qtd" inputmode="decimal" value="${String(i.qtd || 1).replace('.', ',')}" required></label></div>
    <details ${i.leve ? 'open' : ''}><summary>Tem promoção</summary><div class="par"><label>Leve<input name="leve" inputmode="numeric" placeholder="3" value="${i.leve || ''}"></label><label>Pague<input name="pague" inputmode="numeric" placeholder="2" value="${i.pague || ''}"></label></div></details>
    <div class="lida"><div id="foto"></div><p id="leitura" role="status"></p></div><div class="par" id="achados"></div><div class="par"><button type="button" id="fotografar">${i.foto ? 'Trocar a foto da etiqueta' : 'Fotografar a etiqueta'}</button></div>
    <label>Setor<select name="setor">${S.ordem.map(s => `<option ${s === L.setor(i.nome || '', S.setores) ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
    <div id="antes">${antes(i)}</div>
    <button type="button" class="link perigo" id="tirarItem" ${novo ? 'hidden' : ''}>Tirar do carrinho</button>`, async () => { if (await gravar()) { fechar(); guardar(); } });
  const forma = folha.firstChild, f = forma.elements;
  // Põe ou atualiza no carrinho. Depois da foto roda sozinho a cada mudança (quieto), para a soma andar na hora.
  async function gravar(quieto) {
    const erro = m => { if (!quieto) avisar(m); return false; };
    if (foto && guardada !== foto) {
      const id = crypto.randomUUID(); guardada = foto; // evita guardar duas vezes
      try { await fotos('readwrite', o => o.put(foto, id)); idFoto = id; } catch { avisar('O item entrou, mas não consegui guardar a foto.'); }
    }
    const x = { nome: f.nome.value.trim(), ean, preco: L.centavos(f.preco.value), qtd: L.numero(f.qtd.value) };
    if (!x.nome || !x.preco || !x.qtd) return erro('Confira o nome, o preço e a quantidade.');
    if (f.leve.value.trim() || f.pague.value.trim()) {
      x.leve = Number(f.leve.value); x.pague = Number(f.pague.value);
      if (!L.promoCerta(x.leve, x.pague)) return erro('Na promoção, o "leve" precisa ser maior que o "pague".');
    }
    if (idFoto) x.foto = idFoto;
    if (mexeu) S.setores[L.limpo(x.nome)] = f.setor.value;
    const onde = S.carrinho.indexOf(posto); if (onde < 0) S.carrinho.unshift(x); else S.carrinho[onde] = x;
    posto = x;
    const base = novo ? faltam[f.lista?.value || -1] : null; // a lista pode ter sido trocada pela compartilhada enquanto a folha estava aberta
    const l = S.lista.find(p => base ? p === base || (p.id && p.id === base.id) : !novo && L.mesmo(p, x));
    if (marcado && marcado !== base) desmarcar();
    if (l) l.ok = true; if (novo) marcado = base;
    aba = 'carrinho'; if (onde < 0) novoItem = x.nome;
    return true;
  }
  const desmarcar = () => { const l = S.lista.find(p => p === marcado || (p.id && p.id === marcado.id)); if (l) l.ok = false; };
  const jaPor = async () => {
    if (!novo || !await gravar(true) || !forma.isConnected) return;
    guardar(); forma.querySelector('.forte').textContent = 'Pronto'; folha.querySelector('#tirarItem').hidden = false;
    leitura.textContent = `Já somou no carrinho: ${L.reais(L.total([posto]))}. Se o preço estiver errado, corrija aqui.`;
  };
  forma.onchange = () => { if (novo && posto) jaPor(); };
  folha.querySelector('#tirarItem').onclick = () => { S.carrinho = S.carrinho.filter(p => p !== posto); if (marcado) desmarcar(); fechar(); guardar(); };
  const lugar = folha.querySelector('#foto'), botao = folha.querySelector('#fotografar');
  if (i.foto) fotos('readonly', o => o.get(i.foto)).then(b => { if (b && !foto && lugar.isConnected) mostrarFoto(lugar, b, true); }).catch(() => {});
  const campo = k => folha.querySelector(`[name=${k}]`), leitura = folha.querySelector('#leitura'), achados = folha.querySelector('#achados');
  // Só preenche o que está vazio ou que a própria leitura preencheu; o que a pessoa escreveu fica.
  const preencher = (k, v) => { const c = campo(k); if (v && (!c.value || c.value === c.dataset.lido)) { c.value = c.dataset.lido = String(v); if (k === 'nome') c.oninput(); } };
  async function usarFoto(b) {
    foto = b; mostrarFoto(lugar, b, true); botao.textContent = 'Tirar outra foto'; achados.replaceChildren();
    leitura.textContent = 'Lendo a etiqueta... Na primeira vez demora mais, porque baixa o leitor (uns 13 MB).';
    let r; const valendo = () => foto === b && leitura.isConnected;
    try { r = await lerEtiqueta(b); } catch (e) { console.warn('etiqueta', e.message); if (valendo()) leitura.textContent = 'Não consegui ler a foto. Digite o preço ou tire outra.'; return; }
    if (!valendo()) return;
    preencher('nome', r.nome); preencher('preco', r.preco ? emReais(r.preco) : '');
    if (r.leve) { preencher('leve', r.leve); preencher('pague', r.pague); folha.querySelector('details').open = true; }
    leitura.textContent = r.preco ? 'Confira com a etiqueta e toque em Salvar.' : 'Não achei o preço na foto. Chegue mais perto e tire outra, ou digite.';
    if (r.precos.some(p => emReais(p) !== campo('preco').value)) achados.replaceChildren(...r.precos.map(p => {
      const x = document.createElement('button'); x.type = 'button'; x.textContent = L.reais(p);
      x.onclick = () => { const c = campo('preco'); c.value = c.dataset.lido = emReais(p); if (posto) jaPor(); }; return x;
    }));
    if (r.preco) await jaPor();
    if (r.ean && !ean) { ean = r.ean; const nome = await nomeDoCodigo(ean); if (valendo() && nome) { preencher('nome', nome); await jaPor(); } }
    if (valendo()) folha.querySelector('#antes').innerHTML = antes({ nome: campo('nome').value, ean });
  }
  botao.onclick = async () => {
    const v = lugar.querySelector('video');
    if (v) {
      if (!v.videoWidth) return;
      const b = await tirarFoto(v); parar(); parar = () => {};
      if (b) usarFoto(b); else avisar('A foto não saiu. Tente de novo.');
      return;
    }
    const minha = vez; botao.disabled = true;
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 } } });
      const solta = () => s.getTracks().forEach(t => t.stop());
      if (minha !== vez) return solta();
      parar = solta;
      const n = document.createElement('video'); n.muted = n.playsInline = true; n.srcObject = s;
      lugar.replaceChildren(n); botao.textContent = 'Tirar a foto'; await n.play();
    } catch (e) { console.warn('foto', e.name, e.message); if (minha === vez) avisar('A câmera não abriu. Libere a câmera para o app.'); }
    botao.disabled = false;
  };
  const st = folha.querySelector('[name=setor]');
  st.onchange = () => { mexeu = true; };
  const sl = campo('lista'); if (sl) sl.onchange = () => { escolheu = true; };
  const combinar = () => {
    const nome = campo('nome').value;
    if (sl && !escolheu) { const l = L.naLista({ nome, ean }, faltam, S.setores); sl.value = l ? faltam.indexOf(l) : ''; }
    if (mexeu) return;
    st.value = L.setor(nome, S.setores);
    if (st.value === 'Outros' && sl?.value) st.value = L.setor(faltam[sl.value].nome, S.setores);
  };
  campo('nome').oninput = combinar; combinar();
  if (i.daLista) campo('nome').dataset.lido = i.nome; // o nome da lista é só a base: a etiqueta pode completar
  if (i.fotoNova) usarFoto(i.fotoNova); else campo(i.nome ? 'preco' : 'nome').focus();
}
const antes = p => {
  const m = p.nome ? L.porMercado(S.compras, p).slice(0, 3) : [];
  return m.length ? `<h2>Você já pagou</h2><ul>${m.map(h => `<li><span class="nome">${esc(h.mercado)}<small>${dia(h.data)}</small></span><b>${L.reais(h.preco)}</b></li>`).join('')}</ul>` : '';
};

async function nomeDoCodigo(ean) {
  const meu = L.produtos(S.compras).concat(S.carrinho).find(p => p.ean === ean);
  if (meu) return meu.nome;
  try {
    const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${ean}.json?fields=product_name,product_name_pt,brands,quantity`, { signal: AbortSignal.timeout(6000) });
    const p = r.ok ? (await r.json()).product : null;
    if (p) return [p.product_name_pt || p.product_name, String(p.brands || '').split(',')[0], p.quantity].filter(Boolean).join(' ').slice(0, 120);
  } catch { /* sem internet: a pessoa digita o nome */ }
  return '';
}
async function procurar(ean) {
  abrir(`<h2>Procurando o produto</h2><p>Código ${ean}</p>`);
  const minha = vez, nome = await nomeDoCodigo(ean);
  if (minha !== vez) return; // fechou a folha enquanto procurava
  item({ nome, ean });
  if (!nome) avisar('Não achei este código. Escreva o nome uma vez e o app lembra.');
}

async function ler() {
  abrir(`<h2>Ler código de barras</h2><p id="dica">Aponte para o código de barras, ou fotografe a etiqueta para o app ler o nome e o preço.</p><div class="mira"><video muted playsinline></video></div>
    <div class="par"><button type="button" class="forte" id="tirar">Fotografar a etiqueta</button></div>
    <label>Ou digite os números<input name="ean" inputmode="numeric" maxlength="14" autocomplete="off"></label>`, f => {
    const e = f.ean.value.trim();
    if (/^\d{8,14}$/.test(e)) procurar(e); else avisar('O código tem de 8 a 14 números.');
  });
  folha.querySelector('#tirar').onclick = async () => {
    const v = folha.querySelector('video'); if (!v?.videoWidth) return avisar('Espere a câmera abrir.');
    const b = await tirarFoto(v); if (b) item({ fotoNova: b }); else avisar('A foto não saiu. Tente de novo.');
  };
  camera(['EAN_13', 'EAN_8', 'UPC_A', 'UPC_E'], procurar);
}

async function camera(tipos, aoLer) {
  const minha = vez;
  try {
    const { BrowserMultiFormatReader: Leitor, BarcodeFormat: F } = ZXingBrowser;
    const leitor = new Leitor(); leitor.possibleFormats = tipos.map(t => F[t]);
    const c = await leitor.decodeFromConstraints({ video: { facingMode: 'environment', width: { ideal: 1920 } } }, folha.querySelector('video'), (r, _, ctl) => {
      if (!r || minha !== vez) return;
      ctl.stop(); if (navigator.vibrate) navigator.vibrate(60); aoLer(r.getText());
    });
    if (minha !== vez) c.stop(); else parar = () => c.stop();
  } catch (e) {
    console.warn('camera', e.name, e.message);
    if (minha !== vez) return;
    folha.querySelector('.mira').remove();
    $('#dica').textContent = 'A câmera não abriu. Libere a câmera para o app ou volte e digite.';
  }
}

const nomesMercado = () => `<datalist id="ms">${mercados().map(m => `<option value="${esc(m)}">`).join('')}</datalist>`;

// ---- lista compartilhada (vão para o servidor só a lista e a soma do carrinho; produtos, preços e gastos ficam aqui)
const SERVIDOR = 'https://firestore.googleapis.com/v1/projects/minha-cesta-kayke/databases/(default)/documents/listas/';
const CONVITE = 'https://kaykeeditor.github.io/minha-cesta/#lista=';
const ESTADO = { ligando: 'Atualizando...', semrede: 'Sem conexão. Suas mudanças vão quando voltar.' };
let contato = 'ligando', gente = 0, visto, sinais = {}, conversando = false, denovo = false, espera;
const aleatorio = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
const darIds = () => S.lista.forEach((i, n) => { if (!i.id) { i.id = 'i' + aleatorio(6); i.t = Date.now() + n; } });
const pedir = (codigo, filtro = '', opcoes = {}) => fetch(SERVIDOR + codigo + filtro, { cache: 'no-store', signal: AbortSignal.timeout(10000), ...opcoes });
const logo = () => { clearTimeout(espera); espera = setTimeout(conversar, 80); };
const largar = t => { S.comp = undefined; sinais = {}; gente = 0; salvar(); redesenharLista(); avisar(t); };

async function conversar() {
  if (!S.comp) return;
  if (conversando) { denovo = true; return; }
  conversando = true;
  const comp = S.comp, era = JSON.stringify([comp, S.lista]);
  try {
    darIds();
    comp.eu ||= 'a' + aleatorio(6);
    const m = L.mudancas(comp.base, S.lista), ks = Object.keys(m), v = L.total(S.carrinho), t = Date.now(), meu = comp.totais?.[comp.eu], mudei = meu?.v !== v || Math.abs(t - meu.t) > 20000; // sem mudança, serve de sinal de que estou aqui
    if (ks.length || mudei) {
      const f = '?currentDocument.exists=true&mask.fieldPaths=__name__' + ks.map(k => '&updateMask.fieldPaths=itens.' + k).join('') + (mudei ? '&updateMask.fieldPaths=totais.' + comp.eu : '');
      const r = await pedir(comp.codigo, f, { method: 'PATCH', body: JSON.stringify({ fields: {
        ...(ks.length && { itens: { mapValue: { fields: L.paraServidor(m) } } }),
        ...(mudei && { totais: { mapValue: { fields: { [comp.eu]: { mapValue: { fields: { v: { integerValue: String(v) }, t: { integerValue: String(t) } } } } } } } })
      } }) });
      if (S.comp !== comp) return;
      if (r.status === 404) return largar('A lista compartilhada foi encerrada. A sua cópia ficou aqui.');
      if (!r.ok) throw r.status;
      comp.base = L.aplicar(comp.base, m);
    }
    const r = await pedir(comp.codigo);
    if (S.comp !== comp) return;
    if (r.status === 404) return largar('A lista compartilhada foi encerrada. A sua cópia ficou aqui.');
    if (!r.ok) throw r.status;
    const doc = await r.json(), remoto = L.doServidor(doc), totais = L.totaisDoServidor(doc);
    if (S.comp !== comp) return;
    darIds();
    // O que mudou aqui durante a conversa vale por cima e vai na próxima.
    const nova = L.emOrdem(L.aplicar(remoto, L.mudancas(comp.base, S.lista)));
    const mudou = JSON.stringify(nova) !== JSON.stringify(L.emOrdem(L.aplicar({}, Object.fromEntries(S.lista.map(i => [i.id, i])))));
    comp.base = remoto; comp.totais = totais; contato = 'certo';
    if (mudou) S.lista = nova;
    if (JSON.stringify([comp, S.lista]) !== era) salvar();
    sinais = L.ouvirSinais(sinais, comp, Date.now());
    const agora = vista(), n = L.conectados(sinais, Date.now());
    if (mudou || agora !== visto) redesenharLista();
    if (n > gente) avisar('O outro aparelho conectou.');
    visto = agora; gente = n;
  } catch { contato = 'semrede'; }
  finally {
    conversando = false;
    const c = $('#contato'); if (c && S.comp) { const [cor, texto] = estado(); if (c.textContent !== texto) c.textContent = texto; $('.junta i').className = cor; }
    if (denovo) { denovo = false; logo(); }
  }
}
// Redesenha sem apagar o que a pessoa está escrevendo.
function redesenharLista() {
  const campo = $('#novo [name=nome]'), texto = campo?.value, foco = campo && document.activeElement === campo, abertos = !!$('#tela details[open]');
  if (aba === 'precos') return;
  desenhar();
  const novo = $('#novo [name=nome]'), d = $('#tela details');
  if (novo && texto !== undefined) { novo.value = texto; if (foco) novo.focus(); }
  if (d && abertos) d.open = true;
}
// shortcut: o plano grátis dá 50 mil leituras por dia (umas 13 horas de tela aberta somando os aparelhos); passar para escuta contínua se faltar.
setInterval(() => { if (S.comp && !document.hidden && !conversando) conversar(); }, 1000);
addEventListener('online', logo);
document.addEventListener('visibilitychange', () => { if (!document.hidden) logo(); });

async function entrar(codigo) {
  try {
    const r = await pedir(codigo);
    if (r.status === 404) return avisar('Esta lista não existe mais. Peça um convite novo.');
    if (!r.ok) throw r.status;
    const remoto = L.doServidor(await r.json()), dela = Object.values(remoto);
    S.lista = S.lista.filter(i => !dela.some(o => L.mesmo(o, i))).map(({ nome, ean, ok }) => ({ nome, ean, ok }));
    darIds();
    S.comp = { codigo, base: remoto }; S.lista = L.emOrdem(L.aplicar(remoto, Object.fromEntries(S.lista.map(i => [i.id, i]))));
    contato = 'ligando'; aba = 'lista'; fechar(); guardar(); avisar('Pronto, vocês estão na mesma lista.');
  } catch { avisar('Não consegui entrar. Confira a internet e tente de novo.'); }
}
const convidar = codigo => abrir(`<h2>Entrar na lista?</h2><p>Você e quem mandou o convite vão ver e mudar a mesma lista. O que já está na sua lista entra junto. Vocês também veem a soma dos dois carrinhos; os produtos, os preços e os gastos continuam só seus.</p>
  <div class="par"><button type="button" class="forte" data-a="entrarLista" data-codigo="${codigo}">Entrar na lista</button></div>`);

Object.assign(acoes, {
  gente: () => S.comp
    ? abrir(`<h2>Lista compartilhada</h2><p>Quem tem o convite vê e muda esta lista. Mande só para quem vai comprar com você.</p>
      <div class="par"><button type="button" class="forte" data-a="mandarConvite">Mandar o convite</button></div>
      <div class="par"><button type="button" data-a="sairLista">Sair da lista</button><button type="button" class="perigo" data-a="encerrarLista">Encerrar para todos</button></div>`)
    : abrir(`<h2>Compartilhar a lista</h2><p>Vocês veem os mesmos itens, o que cada um já pegou e a soma dos dois carrinhos. A lista fica guardada na internet até alguém encerrar.</p>
      <div class="par"><button type="button" class="forte" data-a="criarLista">Criar e convidar</button></div>
      <label>Recebeu um convite? Cole aqui<input name="convite" autocomplete="off" autocapitalize="none"></label>`, f => {
      const c = L.codigoDe(f.convite.value);
      if (c) entrar(c); else avisar('Cole o convite inteiro, do jeito que chegou.');
    }),
  criarLista: async (d, b) => {
    b.disabled = true;
    try {
      darIds();
      const codigo = aleatorio(16), base = L.aplicar({}, L.mudancas({}, S.lista));
      const r = await pedir(codigo, '?currentDocument.exists=false', { method: 'PATCH', body: JSON.stringify({ fields: { itens: { mapValue: { fields: L.paraServidor(base) } } } }) });
      if (!r.ok) throw r.status;
      S.comp = { codigo, base }; contato = 'certo'; guardar(); acoes.gente();
    } catch { b.disabled = false; avisar('Não consegui criar a lista. Confira a internet e tente de novo.'); }
  },
  mandarConvite: () => mandar('Entre na minha lista de compras: ' + CONVITE + S.comp.codigo),
  entrarLista: (d, b) => { b.disabled = true; entrar(d.codigo).finally(() => { b.disabled = false; }); },
  sairLista: () => { if (confirm('Sair da lista? Os itens ficam no seu aparelho, mas param de atualizar.')) {
    const { codigo, eu } = S.comp;
    if (eu) pedir(codigo, '?currentDocument.exists=true&mask.fieldPaths=__name__&updateMask.fieldPaths=totais.' + eu, { method: 'PATCH', body: '{"fields":{}}' }).catch(() => {}); // tira o meu total da soma do outro
    fechar(); largar('Você saiu da lista.');
  } },
  encerrarLista: async () => {
    if (!confirm('Encerrar para todos? A lista sai da internet, e cada um fica com a sua cópia.')) return;
    try {
      const r = await pedir(S.comp.codigo, '', { method: 'DELETE' });
      if (!r.ok) throw r.status;
      fechar(); largar('Lista encerrada.');
    } catch { avisar('Não consegui encerrar. Confira a internet e tente de novo.'); }
  }
});
Object.assign(acoes, {
  fechar, ler,
  digitar: () => item({}),
  marcar: d => { S.lista[d.n].ok = !S.lista[d.n].ok; guardar(); },
  tirar: d => { S.lista.splice(d.n, 1); guardar(); },
  limparPegos: () => { S.lista = S.lista.filter(i => !i.ok); guardar(); },
  pegar: d => item({ ...S.lista[d.n], daLista: S.lista[d.n] }),
  repor: d => { S.lista.push({ nome: d.nome, ean: d.ean, ok: false }); guardar(); },
  editar: d => item(S.carrinho[d.n], Number(d.n)),
  ajustar: () => abrir(`<h2>Mercado e limite</h2><label>Em que mercado você está?<input name="m" list="ms" maxlength="60" value="${esc(S.mercado)}" autocomplete="off"></label>${nomesMercado()}
    <label>Limite de gasto (R$)<input name="l" inputmode="decimal" placeholder="Deixe vazio para não ter limite" value="${S.limite ? (S.limite / 100).toFixed(2).replace('.', ',') : ''}"></label>`, f => {
    const l = L.centavos(f.l.value);
    if (f.l.value.trim() && !l) return avisar('Confira o valor do limite.');
    S.mercado = f.m.value.trim(); S.limite = l || 0; fechar(); guardar();
  }),
  compensa: () => {
    const lado = n => `<h2>Opção ${n}</h2><div class="par"><label>Preço (R$)<input name="p${n}" inputmode="decimal"></label><label>Peso, volume ou unidades<input name="q${n}" inputmode="decimal"></label></div>`;
    abrir(`${lado(1)}<br>${lado(2)}<p id="res" role="status"><br>Use a mesma medida nas duas opções.</p>`);
    folha.firstChild.oninput = e => {
      const f = e.currentTarget.elements, [a, b] = [1, 2].map(n => L.centavos(f['p' + n].value) / L.numero(f['q' + n].value));
      if (!(a > 0 && b > 0 && a < Infinity && b < Infinity)) return;
      $('#res').innerHTML = a === b ? '<br>As duas saem pelo mesmo preço.' : `<br><b class="desce">A opção ${a < b ? 1 : 2} compensa: sai ${Math.round((1 - Math.min(a, b) / Math.max(a, b)) * 100)}% mais barata.</b>`;
    };
  },
  verFoto: async (d, b) => {
    const lugar = b.closest('li').querySelector('.lugar');
    if (lugar.firstChild) return lugar.replaceChildren();
    const f = await fotos('readonly', o => o.get(d.foto)).catch(() => null);
    if (f) mostrarFoto(lugar, f); else avisar('A foto não está neste aparelho.');
  },
  conferir: () => {
    abrir(`<h2>Conferir com o cupom</h2><p>Deixe como está o que bateu. Mude só o que o cupom cobrou diferente.</p>
      <ul>${S.carrinho.map((i, n) => `<li class="linha"><span class="nome">${esc(i.nome)}<small>${conta(i)}. Esperado: ${L.reais(L.total([i]))}</small></span>
        <input name="c${n}" inputmode="decimal" aria-label="Cobrado por ${esc(i.nome)}" value="${emReais(i.cobrado || L.total([i]))}" ${i.cobrado === 0 ? 'disabled' : ''}>
        <label class="falta"><input type="checkbox" name="n${n}" ${i.cobrado === 0 ? 'checked' : ''}>Não veio no cupom</label>
        ${i.foto ? `<button type="button" class="link" data-a="verFoto" data-foto="${i.foto}">Ver etiqueta</button>` : ''}<div class="lugar"></div></li>`).join('')}</ul>
      <label>Cobrado e que você não pegou (R$)<input name="extra" inputmode="decimal" placeholder="Deixe vazio se não teve" value="${S.extra ? emReais(S.extra) : ''}"></label>`, f => {
      const v = S.carrinho.map((_, n) => f['n' + n].checked ? 0 : L.centavos(f['c' + n].value)), extra = L.centavos(f.extra.value);
      if (v.includes(null) || (f.extra.value.trim() && !extra)) return avisar('Confira os valores digitados.');
      S.carrinho.forEach((i, n) => { i.cobrado = v[n]; }); S.extra = extra || 0;
      guardar(); acoes.fecharCompra();
    });
    folha.firstChild.onchange = e => { if (/^n\d+$/.test(e.target.name)) folha.querySelector(`[name=c${e.target.name.slice(1)}]`).disabled = e.target.checked; };
  },
  fecharCompra: () => abrir(`<h2>Fechar a compra</h2><p>Pelas suas contas: ${L.reais(L.total(S.carrinho))}</p>
    <div class="par"><button type="button" data-a="conferir">Conferir item por item</button></div>${resultado(S.carrinho, S.extra)}
    <label>Mercado<input name="m" list="ms" maxlength="60" value="${esc(S.mercado)}" autocomplete="off" required></label>${nomesMercado()}
    <div class="par"><button type="button" data-a="lerCupom">Abrir a nota pelo QR do cupom</button></div>
    <label>Total do cupom (R$)<input name="c" inputmode="decimal" placeholder="Se quiser conferir" value="${L.conferir(S.carrinho).completo ? emReais(L.conferir(S.carrinho, S.extra).cobrado) : ''}"></label><p id="dif" role="status"></p>`, f => {
    const c = L.centavos(f.c.value), m = f.m.value.trim();
    if (!m) return avisar('Escreva o nome do mercado.');
    if (f.c.value.trim() && !c) return avisar('Confira o total do cupom.');
    S.compras.push({ data: Date.now(), mercado: m, cupom: c || 0, itens: S.carrinho, ...(S.extra && { extra: S.extra }) });
    S.carrinho = []; S.extra = 0; S.lista = S.lista.filter(i => !i.ok); S.mercado = m; aba = 'inicio'; fechar(); guardar(); avisar('Compra guardada.');
  }),
  lerCupom: () => {
    abrir('<h2>Ler o QR do cupom</h2><p id="dica">Aponte a câmera para o QR no fim do cupom.</p><div class="mira"><video muted playsinline></video></div>');
    camera(['QR_CODE'], t => {
      const u = L.linkCupom(t);
      if (!u) { acoes.fecharCompra(); return avisar('Este QR não é de uma nota fiscal.'); }
      if (window.Celular) { acoes.fecharCompra(); Celular.abrir(u); return avisar('Veja o total na nota e digite aqui.'); }
      // O Safari só abre outra página com um toque da pessoa.
      abrir(`<h2>Nota encontrada</h2><p>Veja o total na nota e volte para digitar.</p><a class="botao" href="${esc(u)}" target="_blank" rel="noopener">Abrir a nota</a><div class="par"><button type="button" data-a="fecharCompra">Digitar o total</button></div>`);
    });
  },
  ordenar: () => abrir(`<h2>Ordem dos setores</h2><p>Deixe na ordem em que você anda no mercado.</p><ul>${S.ordem.map((s, n) => `<li><span class="nome">${s}</span>${n ? `<button type="button" data-a="subir" data-n="${n}" aria-label="Subir ${s}">Subir</button>` : ''}</li>`).join('')}</ul>`),
  subir: d => { const n = Number(d.n); S.ordem.splice(n - 1, 0, ...S.ordem.splice(n, 1)); guardar(); acoes.ordenar(); },
  mandarLista: () => mandar('Lista de compras\n' + S.ordem.flatMap(s => {
    const xs = S.lista.filter(i => !i.ok && L.setor(i.nome, S.setores) === s);
    return xs.length ? ['', s, ...xs.map(i => '- ' + i.nome)] : [];
  }).join('\n')),
  pdf: d => {
    const c = S.compras[d.n];
    $('#papel').innerHTML = `<h1>${esc(c.mercado)}</h1><p>${dia(c.data)}</p><table><tr><th>Produto<th>Quantidade<th>Preço<th>Total</tr>${c.itens.map(i => `<tr><td>${esc(i.nome)}<td>${quantia(i.qtd)}${i.leve ? ` (leve ${i.leve}, pague ${i.pague})` : ''}<td>${L.reais(i.preco)}<td>${L.reais(L.total([i]))}</tr>`).join('')}</table><p>Suas contas: ${L.reais(L.total(c.itens))}${c.cupom ? `. Cupom: ${L.reais(c.cupom)}` : ''}</p>`;
    fechar(); if (window.Celular) Celular.imprimir(); else print();
  },
  verPreco: d => abrir(`<h2>${esc(d.nome)}</h2>${grafico(L.historico(S.compras, d))}<p>Do mais novo para o mais antigo.</p><ul>${L.historico(S.compras, d).map(h => `<li><span class="nome">${esc(h.mercado)}<small>${dia(h.data)}</small></span><b>${L.reais(h.preco)}</b></li>`).join('')}</ul>`),
  verCompra: d => {
    const c = S.compras[d.n], t = L.total(c.itens);
    abrir(`<h2>${esc(c.mercado)}</h2><p>${dia(c.data)}. Suas contas: ${L.reais(t)}${c.cupom ? `. Cupom: ${L.reais(c.cupom)}` : ''}</p>${c.cupom ? `<p>${diferenca(c.cupom, t)}</p>` : ''}${resultado(c.itens, c.extra)}
      <ul>${c.itens.map(i => `<li class="linha"><span class="nome">${esc(i.nome)}<small>${conta(i)}</small></span><b>${L.reais(L.total([i]))}</b>${i.foto ? `<button type="button" class="link" data-a="verFoto" data-foto="${i.foto}">Ver etiqueta</button><div class="lugar"></div>` : ''}</li>`).join('')}</ul>
      <div class="par"><button type="button" data-a="pdf" data-n="${d.n}">Fazer PDF</button></div>
      <button type="button" class="link perigo" data-a="apagarCompra" data-n="${d.n}">Apagar esta compra</button>`);
  },
  apagarCompra: d => { if (confirm('Apagar esta compra e os preços dela?')) { S.compras.splice(d.n, 1); fechar(); guardar(); } },
  salvarCopia: async () => {
    const t = JSON.stringify({ ...S, comp: undefined }), nome = // o convite não vai na cópia
      `minha-cesta-${new Date().toISOString().slice(0, 10)}.json`;
    if (window.Celular) return Celular.salvar(nome, t);
    const arq = new File([t], nome, { type: 'application/json' });
    if ('standalone' in navigator && navigator.canShare?.({ files: [arq] })) {
      try { await navigator.share({ files: [arq] }); } catch (e) { if (e.name !== 'AbortError') avisar('Não consegui salvar a cópia.'); }
      return;
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([t], { type: 'application/json' })); a.download = nome; a.click();
  },
  abrirCopia: () => $('#arquivo').click()
});
const resultado = (itens, extra) => {
  const r = L.conferir(itens, extra);
  if (!itens.some(i => i.cobrado !== undefined)) return '';
  const linhas = r.erros.map(e => `<li><span class="nome">${esc(e.nome)}<small>Esperado ${L.reais(e.esperado)}</small></span><b class="${e.cobrado > e.esperado ? 'sobe' : 'desce'}">${e.cobrado ? L.reais(e.cobrado) : 'Não veio'}</b></li>`);
  if (extra) linhas.push(`<li><span class="nome">Cobrado e que você não pegou</span><b class="sobe">${L.reais(extra)}</b></li>`);
  return `${r.completo ? '' : '<p>Faltou conferir o que você mudou depois.</p>'}${linhas.length ? `<h2>Diferenças no cupom</h2><ul>${linhas.join('')}</ul>${r.saldo ? `<p>No total, cobraram ${L.reais(Math.abs(r.saldo))} a ${r.saldo > 0 ? 'mais' : 'menos'}.</p>` : ''}` : '<p><b class="desce">Todos os itens conferidos bateram.</b></p>'}`;
};
const mandar = async t => {
  if (window.Celular) return Celular.mandar(t);
  if (navigator.share) { try { await navigator.share({ text: t }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(t); avisar('Copiado.'); } catch { avisar('Não consegui copiar.'); }
};
function grafico(h) {
  if (h.length < 2) return '';
  const p = [...h].reverse(), v = p.map(x => x.preco), a = Math.min(...v), b = Math.max(...v);
  const xy = v.map((y, i) => [12 + i * 296 / (v.length - 1), b === a ? 45 : 78 - (y - a) * 66 / (b - a)]);
  return `<svg class="grafico" viewBox="0 0 320 90" role="img" aria-label="Preço de ${L.reais(a)} a ${L.reais(b)} em ${h.length} compras"><polyline points="${xy.map(q => q.join()).join(' ')}"/>${xy.map(q => `<circle cx="${q[0]}" cy="${q[1]}" r="4"/>`).join('')}</svg><p>Menor ${L.reais(a)}, maior ${L.reais(b)}.</p>`;
}
const diferenca = (c, t) => c === t ? '<b class="desce">Bateu certinho.</b>' : `<b class="${c > t ? 'sobe' : 'desce'}">O cupom deu ${L.reais(Math.abs(c - t))} a ${c > t ? 'mais' : 'menos'}. ${c > t ? 'Confira os preços e as quantidades antes de sair.' : ''}</b>`;

document.addEventListener('click', e => {
  const b = e.target.closest('[data-a],[data-aba]'); if (!b) return;
  if (b.dataset.aba) { aba = b.dataset.aba; desenhar(); scrollTo(0, 0); } else acoes[b.dataset.a](b.dataset, b);
});
document.addEventListener('submit', e => {
  if (e.target.id !== 'novo') return;
  e.preventDefault(); const nome = e.target.elements.nome.value.trim(); if (!nome) return;
  if (S.lista.some(i => L.mesmo(i, { nome }))) return avisar('Este item já está na lista.');
  S.lista.push({ nome, ean: '', ok: false }); novoItem = nome; guardar(); $('#novo [name=nome]').focus();
});
document.addEventListener('input', e => {
  if (e.target.id === 'busca') for (const l of document.querySelectorAll('[data-busca]')) l.hidden = !l.dataset.busca.includes(L.limpo(e.target.value));
  if (e.target.name === 'c') { const c = L.centavos(e.target.value); $('#dif').innerHTML = c ? diferenca(c, L.total(S.carrinho)) : ''; }
});
document.addEventListener('change', async e => {
  if (e.target.id !== 'arquivo' || !e.target.files[0]) return;
  try {
    const d = L.lerCopia(await e.target.files[0].text());
    if (confirm(`A cópia tem ${d.compras.length} compras. Trocar tudo o que está no app por ela?`)) { S = d; guardar(); avisar('Cópia aberta.'); }
  } catch { avisar('Este arquivo não é uma cópia da Minha Cesta.'); }
  e.target.value = '';
});
desenhar();
if (!window.Celular && location.protocol === 'https:') {
  // Versão nova entra sozinha, mas nunca no meio de um produto sendo anotado.
  const sw = navigator.serviceWorker, tinha = sw?.controller; let nova = false;
  const trocar = () => { if (nova && !folha.open && !/^(INPUT|SELECT)$/.test(document.activeElement.tagName)) { nova = false; location.reload(); } };
  sw?.addEventListener('controllerchange', () => { nova = !!tinha; trocar(); });
  folha.addEventListener('close', () => setTimeout(trocar, 300));
  sw?.register('sw.js').then(g => document.addEventListener('visibilitychange', () => { if (!document.hidden) { trocar(); g.update().catch(() => {}); } })).catch(() => {});
  navigator.storage?.persist?.();
}
function lerConvite() {
  const c = L.codigoDe(location.hash);
  if (!c) return;
  history.replaceState(null, '', location.pathname);
  if (S.comp?.codigo !== c) convidar(c);
}
lerConvite(); addEventListener('hashchange', lerConvite);
if (S.comp) logo();
