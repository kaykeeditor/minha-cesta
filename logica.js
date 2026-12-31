// Contas da Minha Cesta. Dinheiro sempre em centavos.
(function (raiz) {
  const centavos = s => {
    s = String(s).replace(/[^\d.,]/g, '');
    if (!/\d/.test(s)) return null;
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    const n = Math.round(Number(s) * 100);
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const numero = s => {
    const n = Number(String(s).trim().replace(',', '.'));
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const reais = c => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const limpo = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
  const mesmo = (a, b) => !!(a.ean && a.ean === b.ean) || limpo(a.nome) === limpo(b.nome);
  // Na promoção "leve 3, pague 2", cada grupo completo de 3 custa 2; o que sobra custa o preço cheio.
  const pagas = i => i.leve ? Math.floor(i.qtd / i.leve) * i.pague + i.qtd % i.leve : i.qtd;
  const total = itens => itens.reduce((t, i) => t + Math.round(i.preco * pagas(i)), 0);
  const promoCerta = (leve, pague) => Number.isInteger(leve) && Number.isInteger(pague) && pague > 0 && leve > pague;

  // Compara o que era esperado com o que o cupom cobrou (cobrado 0 = não veio no cupom).
  const conferir = (itens, extra = 0) => {
    const vistos = itens.filter(i => i.cobrado !== undefined);
    const cobrado = vistos.reduce((t, i) => t + i.cobrado, 0) + extra;
    return {
      completo: itens.length > 0 && vistos.length === itens.length, cobrado, saldo: cobrado - total(vistos),
      erros: vistos.map(i => ({ nome: i.nome, esperado: total([i]), cobrado: i.cobrado })).filter(e => e.esperado !== e.cobrado)
    };
  };

  // Todos os preços já pagos por um produto, do mais novo para o mais antigo.
  const historico = (compras, p) => compras
    .flatMap(c => c.itens.filter(i => mesmo(i, p)).map(i => ({ preco: i.preco, mercado: c.mercado, data: c.data })))
    .sort((a, b) => b.data - a.data);

  // Último preço em cada mercado, do mais barato para o mais caro.
  const porMercado = (compras, p) => {
    const m = new Map();
    for (const h of historico(compras, p)) if (!m.has(limpo(h.mercado))) m.set(limpo(h.mercado), h);
    return [...m.values()].sort((a, b) => a.preco - b.preco);
  };

  // Quanto a lista custaria em cada mercado: primeiro quem tem mais itens conhecidos.
  const listaPorMercado = (compras, lista) => {
    const m = new Map();
    for (const p of lista) for (const h of porMercado(compras, p)) {
      const k = limpo(h.mercado), x = m.get(k) || { mercado: h.mercado, soma: 0, itens: 0 };
      x.soma += h.preco; x.itens++; m.set(k, x);
    }
    return [...m.values()].sort((a, b) => b.itens - a.itens || a.soma - b.soma);
  };

  // Soma o último preço pago de cada item da lista.
  const estimar = (compras, lista) => {
    const ps = lista.map(p => historico(compras, p)[0]).filter(Boolean);
    return { soma: ps.reduce((t, h) => t + h.preco, 0), sem: lista.length - ps.length };
  };

  const produtos = compras => {
    const r = [];
    for (const c of [...compras].sort((a, b) => b.data - a.data))
      for (const i of c.itens) if (!r.some(p => mesmo(p, i))) r.push({ nome: i.nome, ean: i.ean });
    return r;
  };

  // Comprado 3 vezes ou mais e já passou do intervalo médio entre as compras.
  const acabando = (compras, agora) => produtos(compras).filter(p => {
    const d = [...new Set(historico(compras, p).map(h => h.data))];
    return d.length >= 3 && agora - d[0] >= (d[0] - d[d.length - 1]) / (d.length - 1);
  });

  // Produtos que ficaram mais caros entre as duas últimas compras, da maior alta para a menor.
  const altas = compras => produtos(compras).map(p => {
    const [novo, velho] = historico(compras, p);
    return { ...p, novo, velho, sobe: velho ? novo.preco / velho.preco - 1 : 0 };
  }).filter(p => p.sobe > 0).sort((a, b) => b.sobe - a.sobe);

  const SETORES = {
    'Hortifruti': 'banana maca laranja limao mamao manga uva melancia abacaxi abacate tomate cebola alho batata cenoura alface couve repolho pepino pimentao abobora mandioca fruta verdura legume cheiro-verde',
    'Padaria': 'pao paes bolo rosca torrada bisnaguinha',
    'Açougue e peixe': 'carne frango linguica bife costela picanha alcatra patinho acem moida peixe tilapia sardinha porco bacon salsicha',
    'Frios e laticínios': 'leite queijo mussarela presunto iogurte manteiga margarina requeijao mortadela ovo ovos',
    'Mercearia': 'arroz feijao macarrao acucar sal oleo azeite cafe farinha fuba molho extrato milho ervilha atum biscoito bolacha chocolate achocolatado aveia tempero vinagre maionese ketchup',
    'Bebidas': 'agua suco refrigerante cerveja vinho cha energetico',
    'Congelados': 'pizza lasanha sorvete acai hamburguer nugget nuggets',
    'Limpeza': 'sabao detergente amaciante desinfetante sanitaria esponja alcool vassoura rodo lustra saco',
    'Higiene': 'sabonete shampoo xampu condicionador dental dente desodorante papel fralda absorvente algodao',
    'Outros': ''
  };
  // shortcut: adivinha pela primeira palavra conhecida do nome; a pessoa corrige no item e o app lembra.
  const setor = (nome, corrigidos) => {
    const k = limpo(nome).replace('agua sanitaria', 'sanitaria');
    if (corrigidos && Object.hasOwn(corrigidos, limpo(nome))) return corrigidos[limpo(nome)];
    for (const w of k.split(/[^a-z-]+/)) for (const s in SETORES) if (w && SETORES[s].split(' ').includes(w)) return s;
    return 'Outros';
  };
  const ordemCerta = o => [...new Set([...(Array.isArray(o) ? o : []).filter(s => Object.hasOwn(SETORES, s)), ...Object.keys(SETORES)])];

  // O QR do cupom só pode levar a uma página do governo.
  const linkCupom = t => {
    try { const u = new URL(t); return /^https?:$/.test(u.protocol) && u.hostname.endsWith('.gov.br') ? u.href : null; }
    catch { return null; }
  };

  const doMes = (compras, ano, mes) => compras.filter(c => {
    const d = new Date(c.data);
    return d.getFullYear() === ano && d.getMonth() === mes;
  });

  // Acha na lista o item que combina com o nome completo do produto: "arroz integral" e "ARROZ PRATO FINO INT 1kg".
  const palavras = s => limpo(s).replace(/\d+[a-z]*/g, ' ').split(/[^a-z]+/).filter(p => p.length > 1 && !['de', 'da', 'do', 'das', 'dos', 'com', 'sem', 'em', 'para', 'kg', 'un', 'ml', 'lt', 'pct'].includes(p));
  const naLista = (x, lista, corrigidos) => {
    const P = palavras(x.nome), junto = P.join(''), sx = setor(x.nome, corrigidos); let melhor = null, nota = 0;
    const bate = (l, p, n) => l === p || l + 's' === p || p + 's' === l || l + 'es' === p || p + 'es' === l || (l.length > 4 && p.startsWith(l)) || (p.length >= n && l.startsWith(p)); // etiqueta abrevia e gruda
    for (const i of lista) {
      if (mesmo(i, x)) return i;
      const Q = palavras(i.nome), si = setor(i.nome, corrigidos), colado = Q.join('');
      if (!Q.length || (sx !== si && sx !== 'Outros' && si !== 'Outros')) continue;
      if (P.some(p => /^(creme|cond|coco)/.test(p) && !Q.some(q => q.slice(0, 4) === p.slice(0, 4)))) continue; // creme de leite e leite condensado não são leite
      const n = colado.length > 5 && junto.includes(colado) ? Q.length : P.some(p => bate(Q[0], p, 4)) ? Q.filter((q, k) => P.some(p => bate(q, p, k ? 3 : 4))).length : 0;
      if (n / Q.length >= .5 && n + n / Q.length > nota) { nota = n + n / Q.length; melhor = i; }
    }
    return melhor;
  };

  // ---- foto da etiqueta: do texto lido (linhas com posição e altura) para preço, nome e código
  const eanCerto = e => /^\d{8}$|^\d{12,13}$/.test(e) && [...e].reverse().reduce((s, d, i) => s + d * (i % 2 ? 3 : 1), 0) % 10 === 0;
  const NAO_NOME = /pre[cç]o|varejo|atacado|unidade|partir|m[eé]dia|trib|\bc[oó]d\b|validade|oferta|cr[eé]d|\bcada\b|embalagem|%|r\$|\d\d\/\d\d/i;
  const etiqueta = linhas => {
    const pedaco = (a, b) => /^(r\$?s?)?\s?\d{1,4}[.,]?$/i.test(a.texto) && /^[.,]?\s?\d\d$/.test(b.texto) && b.x > a.x && b.a < a.a * 1.3 && b.a > a.a * .3
      && b.x - b.l / 2 - a.x - a.l / 2 < a.a * .6 && Math.abs(b.y - a.y) < a.a * .6; // centavos separados do número grande
    const todas = linhas.flatMap(a => [a, ...linhas.filter(b => b !== a && pedaco(a, b)).map(b => ({ ...a, texto: a.texto.replace(/[.,]$/, '') + ',' + b.texto.slice(-2) }))]);
    const achados = todas.flatMap(l => /\bkg\b|\b100 ?g|litro|m[eé]dia|trib|%|\d\/\d/i.test(l.texto) ? [] :
      [...l.texto.matchAll(/(?<![\d.,])(\d{1,4}|\d\.\d{3})\s?[.,]\s?(\d\d)(?![\d.,]?\d)/g)].map(m => ({ v: Number(m[1].replace('.', '') + m[2]), l })).filter(p => p.v));
    const maior = Math.max(0, ...achados.map(p => p.l.a)), grandes = achados.filter(p => p.l.a > maior * .8), texto = linhas.map(l => l.texto).join(' ');
    // Com atacado e varejo na mesma etiqueta, vale o preço de uma unidade, que é o mais alto.
    const pacote = p => grandes.some(o => [2, 3, 4, 5, 6, 10, 12].some(n => o.v * n === p.v)); // total do pacote fechado
    const certo = grandes.filter(p => !pacote(p)).sort((x, y) => /atacado|varejo|partir|leve/i.test(texto) ? y.v - x.v : y.l.a - x.l.a)[0];
    const r = { preco: certo?.v || 0, precos: [...new Set([certo, ...achados.sort((x, y) => y.l.a - x.l.a)].filter(Boolean).map(p => p.v))].slice(0, 4), nome: '', ean: '' };
    for (const l of linhas) for (const [e] of l.texto.replace(/(\d) (?=\d)/g, '$1').matchAll(/(?<!\d)\d{13}(?!\d)/g)) if (eanCerto(e)) r.ean = e;
    const promo = texto.match(/leve\s*(\d{1,2})\D{0,12}?pague\s*(\d{1,2})/i);
    if (promo && promoCerta(+promo[1], +promo[2])) { r.leve = +promo[1]; r.pague = +promo[2]; }
    if (!certo) return r;
    const c = certo.l, letras = l => (l.texto.match(/\p{L}/gu) || []).length, perto = l => Math.hypot(l.x - c.x, l.y - c.y) / c.a;
    const bons = linhas.filter(l => l !== c && letras(l) > 4 && l.a < c.a * 1.1 && perto(l) < 9 && !NAO_NOME.test(l.texto));
    const nota = l => Math.min(letras(l), 22) / (2 + perto(l)) * (/\p{Ll}{3}/u.test(l.texto) ? .4 : 1), // etiqueta é em maiúsculas; o resto costuma ser da embalagem
      n = bons.sort((x, y) => nota(y) - nota(x))[0];
    if (!n) return r;
    const junto = linhas.filter(l => l === n || (l !== c && !NAO_NOME.test(l.texto) && letras(l) > 1 && l.texto.length > 2 && !/^u\s?n\b|[.,]\d\d$/i.test(l.texto) && Math.abs(l.y - n.y) < n.a * 1.5 && Math.abs(l.y - n.y) > n.a * .4
      && l.a > n.a * .65 && l.a < n.a * 1.5 && Math.abs(l.x - n.x) < (l.l + n.l) / 2)); // o nome costuma ocupar duas linhas
    r.nome = junto.sort((x, y) => x.y - y.y).slice(0, 3).map(l => l.texto).join(' ').slice(0, 120);
    return r;
  };

  // ---- lista compartilhada: cada item tem um id; "base" é o que o servidor tinha na última conversa
  const ID = /^i[0-9a-f]{12}$/, CODIGO = /^[0-9a-f]{32}$/;
  const itemLista = i => i && ID.test(i.id) && typeof i.nome === 'string' && i.nome.trim() && Number.isFinite(i.t)
    ? { id: i.id, nome: i.nome.slice(0, 120), ean: /^\d{8,14}$/.test(i.ean) ? i.ean : '', ok: !!i.ok, t: i.t } : null;
  const porId = lista => Object.fromEntries(lista.map(itemLista).filter(Boolean).map(i => [i.id, i]));
  // O que mudou aqui desde a base: item novo ou mudado, ou null se saiu.
  const mudancas = (base, lista) => {
    const agora = porId(lista), m = {};
    for (const k in agora) if (JSON.stringify(agora[k]) !== JSON.stringify(base[k])) m[k] = agora[k];
    for (const k in base) if (!agora[k]) m[k] = null;
    return m;
  };
  const aplicar = (base, m) => {
    const r = { ...base };
    for (const k in m) if (m[k]) r[k] = m[k]; else delete r[k];
    return r;
  };
  // Devolve cópias: mudar um item da lista não pode mudar a base junto.
  const emOrdem = mapa => Object.values(mapa).map(i => ({ ...i })).sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : 1));
  const paraServidor = m => Object.fromEntries(Object.entries(m).filter(([, i]) => i).map(([k, i]) => [k, { mapValue: { fields: {
    nome: { stringValue: i.nome }, ean: { stringValue: i.ean }, ok: { booleanValue: i.ok }, t: { integerValue: String(i.t) }
  } } }]));
  const doServidor = doc => porId(Object.entries(doc?.fields?.itens?.mapValue?.fields || {}).map(([id, v]) => {
    const f = v.mapValue?.fields || {};
    return { id, nome: f.nome?.stringValue, ean: f.ean?.stringValue, ok: f.ok?.booleanValue, t: Number(f.t?.integerValue) };
  }));
  // Total do carrinho de cada aparelho da lista: { aparelho: { v: centavos, t: quando mudou } }
  const EU = /^a[0-9a-f]{12}$/;
  const lerTotais = o => Object.fromEntries(Object.entries(o || {}).filter(([k, x]) => EU.test(k) && x && Number.isSafeInteger(x.v) && x.v >= 0 && x.v < 1e9 && Number.isFinite(x.t)).map(([k, x]) => [k, { v: x.v, t: x.t }]));
  const totaisDoServidor = doc => lerTotais(Object.fromEntries(Object.entries(doc?.fields?.totais?.mapValue?.fields || {}).map(([k, x]) => [k, { v: Number(x.mapValue?.fields?.v?.integerValue), t: Number(x.mapValue?.fields?.t?.integerValue) }])));
  // Carrinho parado há mais de um dia é de outra compra e não entra na soma.
  const somarJuntos = (meu, comp, agora) => {
    const outros = Object.entries(comp?.totais || {}).filter(([k, x]) => k !== comp.eu && agora - x.t < 864e5).map(([, x]) => x.v);
    return outros.length ? { meu, outros, soma: outros.reduce((s, v) => s + v, meu) } : null;
  };
  // Quem está conectado: conta pelo sinal que chega (um a cada 20 s com a tela aberta), porque o relógio dos celulares pode ser diferente.
  const ouvirSinais = (sinais, comp, agora) => Object.fromEntries(Object.entries(comp?.totais || {}).filter(([k]) => k !== comp.eu).map(([k, x]) => {
    const s = sinais[k]; return [k, !s ? { t: x.t, ouvi: Math.abs(agora - x.t) < 50000 ? agora : 0 } : s.t === x.t ? s : { t: x.t, ouvi: agora }];
  }));
  const conectados = (sinais, agora) => Object.values(sinais).filter(s => agora - s.ouvi < 50000).length;
  const codigoDe = s => { const c = String(s).match(/(?:^|[=\s])([0-9a-f]{32})\s*$/); return c ? c[1] : null; };

  // Aceita só uma cópia com o formato certo; o arquivo vem de fora.
  const lerCopia = texto => {
    const d = JSON.parse(texto), ruim = () => { throw new Error('formato'); };
    const nome = v => typeof v === 'string' && v.trim() ? v.slice(0, 120) : ruim();
    const pos = v => Number.isFinite(v) && v > 0 ? v : ruim();
    const cod = v => /^\d{8,14}$/.test(v) ? v : '';
    const zeroOuMais = v => Number.isFinite(v) && v >= 0 ? v : ruim();
    const item = i => ({
      nome: nome(i.nome), ean: cod(i.ean), preco: pos(i.preco), qtd: pos(i.qtd),
      ...(promoCerta(i.leve, i.pague) && { leve: i.leve, pague: i.pague }),
      ...(/^[\w-]{1,40}$/.test(i.foto || '') && { foto: i.foto }),
      ...(i.cobrado !== undefined && { cobrado: zeroOuMais(i.cobrado) })
    });
    if (!d || ![d.lista, d.carrinho, d.compras].every(Array.isArray)) ruim();
    return {
      mercado: String(d.mercado || '').slice(0, 60),
      limite: d.limite ? pos(d.limite) : 0,
      ordem: ordemCerta(d.ordem),
      setores: Object.fromEntries(Object.entries(d.setores || {}).filter(([, s]) => Object.hasOwn(SETORES, s))),
      lista: d.lista.map(i => ({ nome: nome(i.nome), ean: cod(i.ean), ok: !!i.ok, ...(ID.test(i.id) && Number.isFinite(i.t) && { id: i.id, t: i.t }) })),
      ...(d.comp && CODIGO.test(d.comp.codigo) && { comp: { codigo: d.comp.codigo, base: porId(Object.values(d.comp.base || {})), totais: lerTotais(d.comp.totais), ...(EU.test(d.comp.eu) && { eu: d.comp.eu }) } }),
      carrinho: d.carrinho.map(item),
      extra: zeroOuMais(d.extra || 0),
      compras: d.compras.map(c => ({
        data: pos(c.data), mercado: nome(c.mercado), itens: c.itens.map(item),
        cupom: c.cupom ? pos(c.cupom) : 0, ...(c.extra && { extra: pos(c.extra) })
      }))
    };
  };

  const L = { centavos, numero, reais, limpo, mesmo, total, promoCerta, conferir, historico, porMercado, listaPorMercado, estimar, produtos, acabando, altas, SETORES, setor, ordemCerta, linkCupom, doMes, lerCopia, etiqueta, eanCerto, naLista, mudancas, aplicar, emOrdem, paraServidor, doServidor, codigoDe, totaisDoServidor, somarJuntos, ouvirSinais, conectados };
  if (typeof module !== 'undefined') module.exports = L; else raiz.L = L;
})(this);
