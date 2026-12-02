import { SUPABASE } from './config.js';
import { criarDados } from './dados.js';
import {
  GRUPOS, VAGAS_COROINHA, POSICAO_NAVETEIRO, LOCAL_PADRAO, RESTRICOES, CORES, COR_ROTULO, MESES,
  diaDaSemana, fmtDia, fmtData, hojeISO, noMes, idade, temImpedimento, parOrdenado, avisosDaMissa,
  vagasAcolitosPadrao, juntarNomes, ordenarMissas, montarBlocos, calcularSpans, textoDaNota,
  lerArquivoAntigo, converterEstadoAntigo, validarBackup, nomeNoOutroGrupo,
  fimDeSemana, rotuloCurto, outrasNoFimDeSemana,
} from './regras.js';

const db = criarDados(SUPABASE);
const S = { pessoas: [], pares: [], missas: [], escalacoes: [] };
const agora = new Date();
const UI = {
  tela: 'carregando', aba: 'painel', grupo: 'coroinha', ano: agora.getFullYear(), mes: agora.getMonth() + 1,
  tema: 'light', busca: '', ordem: { col: 'nome', dir: 1 }, expandido: null, novaPessoa: false, novaMissa: false,
  confirmar: null, erroNome: null, verInativos: false, importacao: null, emailSessao: '', erroAcesso: '', avisoAcesso: '',
  gerandoImagem: false,
};

const app = document.getElementById('app');
const NAV = [
  { id: 'painel', rotulo: 'Painel', ic: '◆' },
  { id: 'escalas', rotulo: 'Escalas', ic: '▤' },
  { id: 'responsaveis', rotulo: 'Para os Responsáveis', ic: '⎙' },
  { id: 'coroinhas', rotulo: 'Coroinhas', ic: '☺' },
  { id: 'acolitos', rotulo: 'Acólitos', ic: '✚' },
  { id: 'historico', rotulo: 'Histórico', ic: '▥' },
  { id: 'ajustes', rotulo: 'Ajustes', ic: '⚙' },
];

/* ---------- apoio ---------- */
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const novoId = () => crypto.randomUUID();
const porId = (id) => S.pessoas.find((p) => p.id === id);
const missaPorId = (id) => S.missas.find((m) => m.id === id);
const ativos = (grupo) => S.pessoas.filter((p) => p.grupo === grupo && p.ativo).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
const qtdVagas = (m, grupo) => (grupo === 'coroinha' ? VAGAS_COROINHA : m.vagas_acolitos);
const missasDoMes = () => ordenarMissas(S.missas.filter((m) => noMes(m.data, UI.ano, UI.mes)));

function vagasDe(m, grupo) {
  const vagas = Array(qtdVagas(m, grupo)).fill(null);
  for (const e of S.escalacoes) {
    if (e.missa_id === m.id && e.grupo === grupo && e.posicao < vagas.length) vagas[e.posicao] = e.pessoa_id;
  }
  return vagas;
}

// As outras missas do mesmo fim de semana, com as vagas de cada uma. Só os coroinhas têm a regra de uma missa por fim de semana.
function outrasDoFimDeSemana(m, grupo) {
  const fds = grupo === 'coroinha' && fimDeSemana(m.data);
  if (!fds) return [];
  return S.missas.filter((o) => o.id !== m.id && fimDeSemana(o.data) === fds).map((o) => ({ missa: o, vagas: vagasDe(o, grupo) }));
}

function toast(texto, tipo = '') {
  const el = document.getElementById('toast');
  el.textContent = texto;
  el.className = `toast mostra ${tipo}`;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { el.className = 'toast'; }, tipo === 'erro' ? 6000 : 3000);
}

function salvarUi() {
  try {
    localStorage.setItem('escala-ui', JSON.stringify({ aba: UI.aba, grupo: UI.grupo, tema: UI.tema }));
  } catch { /* sem armazenamento: só não lembra a aba */ }
}
function lerUi() {
  try {
    const u = JSON.parse(localStorage.getItem('escala-ui') || '{}');
    if (NAV.some((n) => n.id === u.aba)) UI.aba = u.aba;
    if (GRUPOS[u.grupo]) UI.grupo = u.grupo;
    if (u.tema === 'dark' || u.tema === 'light') UI.tema = u.tema;
  } catch { /* usa o padrão */ }
}

/* ---------- gravação ---------- */
let fila = Promise.resolve();
let pendentes = 0;

function atualizarStatus(erro) {
  const dot = document.getElementById('sync-dot');
  const lbl = document.getElementById('sync-label');
  if (!dot || !lbl) return;
  dot.className = `sync-dot${erro ? ' err' : pendentes ? ' busy' : ''}`;
  lbl.textContent = erro ? 'Não salvou' : pendentes ? 'Salvando…' : db.local ? 'Salvo neste navegador (teste)' : 'Tudo salvo';
}

// Aplica na tela na hora e grava em ordem; se o banco recusar, volta ao que está salvo.
function gravar(mudarLocal, gravarRemoto) {
  mudarLocal();
  render();
  pendentes++;
  atualizarStatus();
  fila = fila.then(gravarRemoto).then(() => {
    pendentes--;
    atualizarStatus();
  }).catch(async (e) => {
    pendentes--;
    console.error(e);
    atualizarStatus(true);
    toast('Não consegui salvar a última mudança. Confira a internet e tente de novo.', 'erro');
    if (pendentes === 0) { try { await recarregar(); } catch { /* segue com a tela atual */ } }
  });
  return fila;
}

async function recarregar() {
  const d = await db.carregar();
  S.pessoas = d.pessoas; S.pares = d.pares; S.missas = d.missas; S.escalacoes = d.escalacoes;
  render();
}

/* ---------- ações ---------- */
function definirVaga(missaId, grupo, posicao, pessoaId) {
  gravar(() => {
    S.escalacoes = S.escalacoes.filter((e) => !(e.missa_id === missaId && e.grupo === grupo && e.posicao === posicao));
    if (pessoaId) S.escalacoes.push({ missa_id: missaId, grupo, posicao, pessoa_id: pessoaId });
  }, () => db.definirVaga(missaId, grupo, posicao, pessoaId || null));
}

function alterarMissa(id, campo, valor) {
  const m = missaPorId(id);
  if (!m) return;
  if ((campo === 'data' || campo === 'hora') && !valor) {
    toast(campo === 'data' ? 'A missa precisa ter uma data.' : 'A missa precisa ter um horário.', 'erro');
    render();
    return;
  }
  if (campo === 'local' && !valor.trim()) {
    toast('A missa precisa ter um local.', 'erro');
    render();
    return;
  }
  gravar(() => { m[campo] = valor || null; }, () => db.salvarMissa({ ...m }));
  if (campo === 'data' && !noMes(valor, UI.ano, UI.mes)) toast(`Missa movida para ${fmtData(valor)}.`);
}

function alterarVagasAcolitos(id, valor) {
  const m = missaPorId(id);
  const n = Math.min(30, Math.max(0, parseInt(valor, 10) || 0));
  if (!m) return;
  const eliminadas = S.escalacoes.filter((e) => e.missa_id === id && e.grupo === 'acolito' && e.posicao >= n).length;
  if (eliminadas) {
    toast('Essas vagas estão preenchidas. Esvazie as últimas antes de reduzir.', 'erro');
    render();
    return;
  }
  gravar(() => { m.vagas_acolitos = n; }, () => db.salvarMissa({ ...m }));
}

function adicionarMissa(data, hora, local) {
  if (!data || !hora) { toast('Preencha a data e o horário da missa.', 'erro'); return; }
  const m = { id: novoId(), data, hora, local: local.trim() || LOCAL_PADRAO, evento: null, observacao: null, cor: null, vagas_acolitos: vagasAcolitosPadrao(data) };
  const [a, mes] = data.split('-').map(Number);
  gravar(() => { S.missas.push(m); UI.novaMissa = false; UI.ano = a; UI.mes = mes; }, () => db.salvarMissa({ ...m }));
}

function removerMissa(id) {
  gravar(() => {
    S.missas = S.missas.filter((m) => m.id !== id);
    S.escalacoes = S.escalacoes.filter((e) => e.missa_id !== id);
    UI.confirmar = null;
  }, () => db.removerMissa(id));
}

function avisarOutroGrupo(grupo, nome, ignorarId) {
  const outro = nomeNoOutroGrupo(S.pessoas, grupo, nome, ignorarId);
  if (!outro) return false;
  toast(`${outro.nome} já está em ${GRUPOS[outro.grupo].varios}. A mesma pessoa não pode estar nos dois grupos.`, 'erro');
  return true;
}

function adicionarPessoa(grupo, nome, responsavel) {
  nome = nome.trim();
  if (!nome) { toast('Escreva o nome.', 'erro'); return; }
  if (avisarOutroGrupo(grupo, nome)) return;
  const igual =S.pessoas.find((p) => p.grupo === grupo && p.nome.toLowerCase() === nome.toLowerCase());
  if (igual) {
    if (igual.ativo) { UI.expandido = igual.id; UI.novaPessoa = false; render(); toast('Esse nome já está no cadastro.'); return; }
    gravar(() => { igual.ativo = true; UI.expandido = igual.id; UI.novaPessoa = false; }, () => db.salvarPessoa({ ...igual }));
    toast('Essa pessoa já tinha saído do grupo e voltou com os dados antigos.');
    return;
  }
  const p = {
    id: novoId(), grupo, nome, responsavel: responsavel.trim(), contato: '', nascimento: null, alergia: '',
    naveta: grupo === 'coroinha' ? 'a_confirmar' : null, observacoes: '', restricoes: [], datas_bloqueadas: [], ativo: true,
  };
  gravar(() => { S.pessoas.push(p); UI.expandido = p.id; UI.novaPessoa = false; }, () => db.salvarPessoa({ ...p }));
}

function alterarPessoa(id, campo, valor) {
  const p = porId(id);
  if (!p) return;
  if (campo === 'nome') {
    const nome = valor.trim();
    const repetido = S.pessoas.some((o) => o.id !== id && o.grupo === p.grupo && o.nome.toLowerCase() === nome.toLowerCase());
    if (!nome || repetido) {
      UI.erroNome = { id, texto: nome ? 'Já existe alguém com esse nome.' : 'O nome não pode ficar em branco.' };
      render();
      return;
    }
    if (avisarOutroGrupo(p.grupo, nome, id)) { render(); return; }
    UI.erroNome = null;
    valor = nome;
  }
  gravar(() => { p[campo] = campo === 'nascimento' || campo === 'naveta' ? (valor || null) : valor; }, () => db.salvarPessoa({ ...p }));
}

function alternarRestricao(id, r, ligar) {
  const p = porId(id);
  if (!p) return;
  gravar(() => { p.restricoes = ligar ? [...new Set([...p.restricoes, r])] : p.restricoes.filter((x) => x !== r); }, () => db.salvarPessoa({ ...p }));
}

function alterarDataBloqueada(id, data, adicionar) {
  const p = porId(id);
  if (!p || !data) return;
  gravar(() => {
    p.datas_bloqueadas = adicionar ? [...new Set([...p.datas_bloqueadas, data])].sort() : p.datas_bloqueadas.filter((d) => d !== data);
  }, () => db.salvarPessoa({ ...p }));
}

function adicionarPar(a, b) {
  if (!a || !b || a === b) return;
  const [x, y] = parOrdenado(a, b);
  if (S.pares.some((p) => p.pessoa_a === x && p.pessoa_b === y)) return;
  gravar(() => { S.pares.push({ pessoa_a: x, pessoa_b: y }); }, () => db.adicionarPar(x, y));
}
function removerPar(a, b) {
  const [x, y] = parOrdenado(a, b);
  gravar(() => { S.pares = S.pares.filter((p) => !(p.pessoa_a === x && p.pessoa_b === y)); }, () => db.removerPar(x, y));
}

// Quem sai do grupo fica inativo, para as escalas passadas continuarem com o nome.
function definirAtivo(id, ativo) {
  const p = porId(id);
  if (!p) return;
  if (ativo && avisarOutroGrupo(p.grupo, p.nome, id)) return;
  gravar(() => { p.ativo = ativo; UI.confirmar = null; if (!ativo) UI.expandido = null; }, () => db.salvarPessoa({ ...p }));
}

/* ---------- pedaços de tela ---------- */
function filtroPeriodo({ comTodos = false } = {}) {
  const anos = S.missas.map((m) => Number(m.data.slice(0, 4)));
  const anoAtual = new Date().getFullYear();
  const min = Math.min(anoAtual, ...anos);
  const max = Math.max(anoAtual + 2, UI.ano, ...anos);
  const opAnos = [];
  for (let a = min; a <= max; a++) opAnos.push(`<option value="${a}"${a === UI.ano ? ' selected' : ''}>${a}</option>`);
  const opMeses = (comTodos ? [`<option value="0"${UI.mes === 0 ? ' selected' : ''}>Ano inteiro</option>`] : [])
    .concat(MESES.map((n, i) => `<option value="${i + 1}"${i + 1 === UI.mes ? ' selected' : ''}>${n}</option>`));
  return `<div class="periodo">
    <label class="campo-mini">Mês<select data-filtro="mes">${opMeses.join('')}</select></label>
    <label class="campo-mini">Ano<select data-filtro="ano">${opAnos.join('')}</select></label>
  </div>`;
}

function seletorGrupo() {
  return `<div class="segmento" role="group" aria-label="Grupo">${Object.entries(GRUPOS).map(([id, g]) =>
    `<button type="button" class="${UI.grupo === id ? 'active' : ''}" aria-pressed="${UI.grupo === id}" data-grupo="${id}">${g.varios}</button>`).join('')}</div>`;
}

function seletorTema() {
  return `<div class="theme-toggle">
    <button class="theme-btn${UI.tema === 'light' ? ' active' : ''}" data-tema="light">Claro</button>
    <button class="theme-btn${UI.tema === 'dark' ? ' active' : ''}" data-tema="dark">Escuro</button>
  </div>`;
}

const resumoRestricoes = (p) => {
  const partes = RESTRICOES.filter((r) => p.restricoes.includes(r.id)).map((r) => r.rotulo);
  if (p.datas_bloqueadas.length) partes.push(`${p.datas_bloqueadas.length} ${p.datas_bloqueadas.length === 1 ? 'data bloqueada' : 'datas bloqueadas'}`);
  const pares = S.pares.filter((x) => x.pessoa_a === p.id || x.pessoa_b === p.id).length;
  if (pares) partes.push(`${pares} ${pares === 1 ? 'restrição com colega' : 'restrições com colegas'}`);
  return partes;
};
const pillStatus = (p) => (resumoRestricoes(p).length
  ? '<span class="pill warn"><span class="dot"></span>Restrito</span>'
  : '<span class="pill ok"><span class="dot"></span>Livre</span>');
const pillNaveta = (p) => {
  if (p.naveta === 'sim') return '<span class="pill ok">Sabe</span>';
  if (p.naveta === 'nao') return '<span class="pill neutral">Não sabe</span>';
  return '<span class="pill warn">A confirmar</span>';
};
const textoIdade = (p) => {
  const i = idade(p.nascimento);
  return i === null ? '—' : `${i} ${i === 1 ? 'ano' : 'anos'}`;
};

/* ---------- painel ---------- */
function paginaPainel() {
  const grupo = UI.grupo;
  const hoje = hojeISO();
  const lista = ativos(grupo);
  const doMes = missasDoMes();
  const minimo = (m) => (grupo === 'coroinha' ? (m.cor === 'roxo' ? 4 : 3) : m.vagas_acolitos);
  const incompletas = doMes.filter((m) => vagasDe(m, grupo).filter(Boolean).length < minimo(m)).length;
  const restritos = lista.filter((p) => resumoRestricoes(p).length).length;

  const datasPorPessoa = new Map();
  for (const e of S.escalacoes) {
    if (e.grupo !== grupo) continue;
    const m = missaPorId(e.missa_id);
    if (!m) continue;
    if (!datasPorPessoa.has(e.pessoa_id)) datasPorPessoa.set(e.pessoa_id, []);
    datasPorPessoa.get(e.pessoa_id).push(m.data);
  }
  const linha = (p) => {
    const datas = datasPorPessoa.get(p.id) || [];
    return {
      p,
      idade: idade(p.nascimento) ?? -1,
      mes: datas.filter((d) => noMes(d, UI.ano, UI.mes)).length,
      ano: datas.filter((d) => d.startsWith(`${UI.ano}-`)).length,
      ultima: datas.filter((d) => d <= hoje).sort().pop() || '',
    };
  };
  const termo = UI.busca.trim().toLowerCase();
  const linhas = lista.filter((p) => !termo || p.nome.toLowerCase().includes(termo) || p.responsavel.toLowerCase().includes(termo)).map(linha);
  const { col, dir } = UI.ordem;
  linhas.sort((a, b) => {
    if (col === 'nome') return dir * a.p.nome.localeCompare(b.p.nome, 'pt-BR');
    if (col === 'status') return dir * (resumoRestricoes(a.p).length - resumoRestricoes(b.p).length);
    return dir * (a[col] < b[col] ? -1 : a[col] > b[col] ? 1 : 0);
  });
  const th = (c, t, cls = '') => `<th class="${cls}" data-ordenar="${c}" aria-sort="${col === c ? (dir > 0 ? 'ascending' : 'descending') : 'none'}">${t}${col === c ? `<span class="arrow">${dir > 0 ? '▲' : '▼'}</span>` : ''}</th>`;
  const corpo = linhas.map(({ p, mes, ano, ultima }) => `<tr>
      <td class="nome-forte">${esc(p.nome)}</td>
      <td class="tabular">${textoIdade(p)}</td>
      <td class="so-largo">${esc(p.responsavel || '—')}</td>
      <td>${pillStatus(p)}</td>
      ${grupo === 'coroinha' ? `<td class="so-largo">${pillNaveta(p)}</td>` : ''}
      <td class="tabular">${mes}</td>
      <td class="tabular so-largo">${ano}</td>
      <td class="tabular">${ultima ? fmtDia(ultima) : '—'}</td>
    </tr>`).join('') || `<tr><td colspan="8" class="empty">Ninguém encontrado.</td></tr>`;

  return `<div class="page-head"><div><h2 class="disp">Painel</h2><div class="desc">Quem pode servir e quantas vezes cada um já foi escalado.</div></div></div>
    <div class="barra-filtros">${seletorGrupo()}${filtroPeriodo()}</div>
    <div class="tiles">
      <div class="tile"><div class="n tabular">${lista.length}</div><div class="lbl">${GRUPOS[grupo].varios} ativos</div></div>
      <div class="tile warn"><div class="n tabular">${restritos}</div><div class="lbl">Com alguma restrição</div></div>
      <div class="tile accent"><div class="n tabular">${incompletas}</div><div class="lbl">Missas incompletas em ${MESES[UI.mes - 1].toLowerCase()}</div></div>
    </div>
    <div class="filter-row"><input class="search" id="busca" type="search" aria-label="Buscar" placeholder="Buscar por nome ou responsável…" value="${esc(UI.busca)}"></div>
    <div class="card"><div class="table-wrap"><table><thead><tr>
      ${th('nome', 'Nome')}${th('idade', 'Idade')}<th class="so-largo sem-ordem">Responsável</th>${th('status', 'Status')}
      ${grupo === 'coroinha' ? '<th class="so-largo sem-ordem">Naveta</th>' : ''}
      ${th('mes', 'No mês')}${th('ano', 'No ano', 'so-largo')}${th('ultima', 'Última')}
    </tr></thead><tbody id="painel-corpo">${corpo}</tbody></table></div></div>`;
}

/* ---------- escalas ---------- */
function cartaoMissa(m) {
  const grupo = UI.grupo;
  const vagas = vagasDe(m, grupo);
  const pessoasGrupo = S.pessoas.filter((p) => p.grupo === grupo);
  const outras = outrasDoFimDeSemana(m, grupo);
  const avisos = avisosDaMissa({ missa: m, grupo, vagas, pessoas: pessoasGrupo, pares: S.pares, outras });
  const comAviso = new Set(avisos.flatMap((a) => a.pessoas));
  const lista = ativos(grupo);

  const selects = vagas.map((valor, pos) => {
    const naveteiro = grupo === 'coroinha' && pos === POSICAO_NAVETEIRO;
    const inativoEscalado = valor && !lista.some((p) => p.id === valor) ? [porId(valor)].filter(Boolean) : [];
    const opcoes = [...inativoEscalado, ...lista].map((p) => {
      const sinais = [];
      if (temImpedimento(p, m)) sinais.push('⚠');
      const ja = outrasNoFimDeSemana(p.id, m, outras);
      if (ja.length) sinais.push(`⚠ já no ${ja.map(rotuloCurto).join(' e ')}`);
      if (naveteiro && p.naveta === 'sim') sinais.push('naveta ✓');
      if (!p.ativo) sinais.push('fora do grupo');
      return `<option value="${p.id}"${p.id === valor ? ' selected' : ''}>${esc(p.nome)}${sinais.length ? ` (${sinais.join(', ')})` : ''}</option>`;
    }).join('');
    return `<div><label class="slot-lbl" for="v-${m.id}-${pos}">${GRUPOS[grupo].um} ${pos + 1}${naveteiro ? ' · naveteiro' : ''}</label>
      <select class="slot-select${valor && comAviso.has(valor) ? ' conflict' : ''}" id="v-${m.id}-${pos}" data-vaga="${m.id}" data-posicao="${pos}">
        <option value="">— vazio —</option>${opcoes}</select></div>`;
  }).join('');

  const confirmando = UI.confirmar === `missa:${m.id}`;
  const remover = confirmando
    ? `<div class="confirm-box sm"><span>Remover esta missa?</span><button class="btn sm danger" data-acao="confirma-remover-missa" data-id="${m.id}">Sim</button><button class="btn sm ghost" data-acao="cancelar">Cancelar</button></div>`
    : `<button type="button" class="btn-icon-remove" data-acao="remover-missa" data-id="${m.id}" title="Remover missa" aria-label="Remover missa">×</button>`;

  const cores = `<button type="button" class="swatch none${!m.cor ? ' active' : ''}" title="Sem destaque" aria-label="Sem destaque" data-cor="" data-id="${m.id}"></button>`
    + CORES.map((c) => `<button type="button" class="swatch${m.cor === c ? ' active' : ''}" style="background:var(--hl-${c})" title="${COR_ROTULO[c]}" aria-label="${COR_ROTULO[c]}" data-cor="${c}" data-id="${m.id}"></button>`).join('');

  const campoVagas = grupo === 'acolito'
    ? `<label class="mtf mtf-vagas"><span>Vagas</span><input type="number" min="0" max="30" inputmode="numeric" value="${m.vagas_acolitos}" data-vagas-acolitos="${m.id}"></label>` : '';

  return `<div class="mass" id="m-${m.id}">
    <div class="mass-top mass-top-edit">
      <label class="mtf"><span>Data</span><input type="date" value="${esc(m.data)}" data-missa="${m.id}" data-campo="data"></label>
      <label class="mtf"><span>Horário</span><input type="time" value="${esc(m.hora)}" data-missa="${m.id}" data-campo="hora"></label>
      <label class="mtf mtf-local"><span>Local</span><input type="text" value="${esc(m.local)}" data-missa="${m.id}" data-campo="local"></label>
      ${campoVagas}${remover}
    </div>
    ${vagas.length ? `<div class="mass-slots">${selects}</div>` : '<div class="sem-vagas">Sem vagas de acólitos nesta missa. Aumente o número em “Vagas” se precisar.</div>'}
    ${avisos.length ? `<div class="mass-alert show">${avisos.map((a) => `<div>⚠ ${esc(a.texto)}</div>`).join('')}</div>` : ''}
    <div class="mass-notes">
      <label>Título<input type="text" placeholder="Ex.: Solenidade de Cristo Rei" value="${esc(m.evento || '')}" data-missa="${m.id}" data-campo="evento"></label>
      <label>Observação<input type="text" placeholder="Ex.: chegar 20 min antes" value="${esc(m.observacao || '')}" data-missa="${m.id}" data-campo="observacao"></label>
      <div class="color-row"><span class="cr-lbl">Cor na tabela</span>${cores}</div>
    </div>
  </div>`;
}

// Junta os avisos do mês num lugar só, porque um deles pode passar batido no meio de tantas missas.
function resumoAvisos({ mostrarSemAvisos = false } = {}) {
  const grupo = UI.grupo;
  const pessoas = S.pessoas.filter((p) => p.grupo === grupo);
  const avisos = missasDoMes().flatMap((m) => avisosDaMissa({ missa: m, grupo, vagas: vagasDe(m, grupo), pessoas, pares: S.pares, outras: outrasDoFimDeSemana(m, grupo) }).map((a) => ({ m, texto: a.texto })));
  const mes = MESES[UI.mes - 1].toLowerCase();
  if (!avisos.length) return mostrarSemAvisos ? `<div class="resumo-ok no-imagem">✓ Nenhum aviso em ${mes}.</div>` : '';
  return `<div class="resumo-avisos" role="status">
    <strong>⚠ ${avisos.length} ${avisos.length === 1 ? 'aviso' : 'avisos'} em ${mes}</strong>
    <div class="lista-avisos">${avisos.map(({ m, texto }) => `<button type="button" data-acao="ir-missa" data-id="${m.id}"><span class="tabular">${fmtDia(m.data)} ${esc(m.hora)}</span> ${esc(texto)}</button>`).join('')}</div>
  </div>`;
}

function formNovaMissa() {
  const prefixo = `${UI.ano}-${String(UI.mes).padStart(2, '0')}-`;
  const hoje = hojeISO();
  const data = hoje.startsWith(prefixo) ? hoje : `${prefixo}01`;
  const local = S.missas.length ? ordenarMissas(S.missas).pop().local : LOCAL_PADRAO;
  return `<form class="card form-missa" data-form="nova-missa">
    <label class="field">Data<input type="date" name="data" required value="${data}"></label>
    <label class="field">Horário<input type="time" name="hora" required value="19:00"></label>
    <label class="field form-missa-local">Local<input type="text" name="local" value="${esc(local)}"></label>
    <div class="form-botoes"><button class="btn primary sm" type="submit">Adicionar</button><button class="btn ghost sm" type="button" data-acao="cancelar-missa">Cancelar</button></div>
  </form>`;
}

function paginaEscalas() {
  const dias = [];
  for (const m of missasDoMes()) {
    const u = dias[dias.length - 1];
    if (u && u.data === m.data) u.missas.push(m); else dias.push({ data: m.data, missas: [m] });
  }
  const corpo = dias.map((d) => `<section class="date-group">
      <div class="date-head"><span class="d">${fmtDia(d.data)}</span><span class="wk">${diaDaSemana(d.data)}</span></div>
      <div class="card">${d.missas.map(cartaoMissa).join('')}</div>
    </section>`).join('') || `<div class="empty card">Nenhuma missa em ${MESES[UI.mes - 1].toLowerCase()} de ${UI.ano}. Use “+ Adicionar missa” para começar este mês.</div>`;

  return `<div class="page-head"><div><h2 class="disp">Escalas</h2><div class="desc">Escolha quem serve em cada missa. Um aviso aparece na hora se houver algum problema.</div></div>
      <button class="btn primary" data-acao="nova-missa">+ Adicionar missa</button></div>
    <div class="barra-filtros">${seletorGrupo()}${filtroPeriodo()}</div>
    ${resumoAvisos()}
    ${UI.novaMissa ? formNovaMissa() : ''}
    ${corpo}`;
}

/* ---------- tabela para os pais ---------- */
function tabelaResponsaveis(grupo, ano, mes) {
  const lista = S.missas.filter((m) => noMes(m.data, ano, mes) && qtdVagas(m, grupo) > 0);
  const blocos = montarBlocos(lista);
  const corpo = blocos.map((bloco, bi) => {
    const linhas = bloco.flatMap((d) => d.missas.map((m) => ({ data: d.data, m })));
    const dia = calcularSpans(linhas, (l) => l.data);
    const local = calcularSpans(linhas, (l) => l.m.local);
    const nota = calcularSpans(linhas, (l) => { const t = textoDaNota(l.m); return t ? `${t}|${l.m.cor || ''}` : ''; }, { soPreenchidas: true });
    const span = (n) => (n > 1 ? ` rowspan="${n}"` : '');
    const trs = linhas.map((l, k) => {
      const vagas = vagasDe(l.m, grupo);
      const nomes = vagas.map((id, pos) => {
        const p = id && porId(id);
        if (!p) return null;
        return grupo === 'coroinha' && pos === POSICAO_NAVETEIRO ? `<strong>${esc(p.nome)}</strong>` : esc(p.nome);
      }).filter(Boolean);
      const texto = textoDaNota(l.m);
      return `<tr>
        ${dia[k] != null ? `<td class="dia"${span(dia[k])}>${fmtDia(l.data)}</td><td class="semana"${span(dia[k])}>${diaDaSemana(l.data)}</td>` : ''}
        <td class="hora tabular">${esc(l.m.hora)}</td>
        ${local[k] != null ? `<td class="local"${span(local[k])}>${esc(l.m.local)}</td>` : ''}
        <td class="escalados">${nomes.length ? juntarNomes(nomes) : '<span class="empty-slot">a confirmar</span>'}</td>
        ${nota[k] != null ? `<td class="nota"${span(nota[k])}${texto && l.m.cor ? ` style="color:var(--hl-${l.m.cor})"` : ''}>${esc(texto)}</td>` : ''}
      </tr>`;
    }).join('');
    return `<tbody class="bloco-${bi % 2 ? 'b' : 'a'}">${trs}</tbody>${bi < blocos.length - 1 ? '<tbody><tr class="share-gap"><td colspan="6"></td></tr></tbody>' : ''}`;
  }).join('') || '<tbody><tr><td colspan="6" class="empty">Nenhuma missa neste mês.</td></tr></tbody>';

  return `<div class="share-card tema-claro" id="tabela-pais">
    <div class="share-head"><div class="t1">GRUPO SÃO TARCÍSIO — ${GRUPOS[grupo].varios.toUpperCase()}</div><div class="t2">ESCALA — ${MESES[mes - 1].toUpperCase()} ${ano}</div></div>
    <table class="share-table"><thead><tr><th>Dia</th><th>Semana</th><th>Horário</th><th>Local</th><th>Escalados</th><th>Observações</th></tr></thead>${corpo}</table>
  </div>`;
}

function paginaResponsaveis() {
  return `<div class="page-head"><div><h2 class="disp">Para os Responsáveis</h2><div class="desc">O mês inteiro numa imagem, sempre em tema claro, pronta para mandar aos pais.</div></div>
      <button class="btn primary" data-acao="salvar-imagem"${UI.gerandoImagem ? ' disabled' : ''}>${UI.gerandoImagem ? 'Gerando…' : 'Salvar imagem do mês'}</button></div>
    <div class="barra-filtros">${seletorGrupo()}${filtroPeriodo()}</div>
    ${resumoAvisos({ mostrarSemAvisos: true })}
    <div class="share-rolagem">${tabelaResponsaveis(UI.grupo, UI.ano, UI.mes)}</div>`;
}

async function salvarImagem() {
  const nomeArquivo = `escala-${UI.grupo === 'coroinha' ? 'coroinhas' : 'acolitos'}-${UI.ano}-${String(UI.mes).padStart(2, '0')}.png`;
  UI.gerandoImagem = true;
  render();
  // A imagem sai sempre na largura do computador, mesmo gerada no celular.
  const palco = document.createElement('div');
  palco.className = 'palco-imagem';
  palco.innerHTML = tabelaResponsaveis(UI.grupo, UI.ano, UI.mes);
  document.body.appendChild(palco);
  try {
    await document.fonts.ready;
    const alvo = palco.firstElementChild;
    const blob = await window.htmlToImage.toBlob(alvo, { pixelRatio: 2, backgroundColor: '#FFFFFF' });
    const arquivo = new File([blob], nomeArquivo, { type: 'image/png' });
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [arquivo] })) {
      try { await navigator.share({ files: [arquivo] }); } catch (e) { if (e.name !== 'AbortError') baixar(arquivo, nomeArquivo); }
    } else {
      baixar(arquivo, nomeArquivo);
      toast('Imagem salva nos downloads.');
    }
  } catch (e) {
    console.error(e);
    toast('Não consegui gerar a imagem. Tire um print da tela desta vez.', 'erro');
  } finally {
    palco.remove();
    UI.gerandoImagem = false;
    render();
  }
}

function baixar(blob, nome) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/* ---------- cadastro ---------- */
function ficha(p) {
  const pares = S.pares.filter((x) => x.pessoa_a === p.id || x.pessoa_b === p.id).map((x) => porId(x.pessoa_a === p.id ? x.pessoa_b : x.pessoa_a)).filter(Boolean);
  const chipsPares = pares.map((o) => `<span class="chip">${esc(o.nome)}<button type="button" aria-label="Tirar ${esc(o.nome)}" data-acao="remover-par" data-id="${p.id}" data-outro="${o.id}">×</button></span>`).join('') || '<span class="nenhuma">nenhuma</span>';
  const chipsDatas = p.datas_bloqueadas.map((d) => `<span class="chip">${fmtData(d)}<button type="button" aria-label="Tirar ${fmtData(d)}" data-acao="remover-data" data-id="${p.id}" data-data="${d}">×</button></span>`).join('') || '<span class="nenhuma">nenhuma</span>';
  const opcoesPar = ativos(p.grupo).filter((o) => o.id !== p.id && !pares.includes(o)).map((o) => `<option value="${o.id}">${esc(o.nome)}</option>`).join('');
  const campo = (rotulo, c, tipo = 'text') => `<label class="field">${rotulo}<input type="${tipo}" value="${esc(p[c] || '')}" data-pessoa="${p.id}" data-campo="${c}"></label>`;
  const naveta = p.grupo === 'coroinha' ? `<label class="field">Sabe naveta?<select data-pessoa="${p.id}" data-campo="naveta">
      ${[['sim', 'Sim'], ['nao', 'Não'], ['a_confirmar', 'A confirmar']].map(([v, t]) => `<option value="${v}"${(p.naveta || 'a_confirmar') === v ? ' selected' : ''}>${t}</option>`).join('')}
    </select></label>` : '';
  const confirmando = UI.confirmar === `pessoa:${p.id}`;
  return `<tr class="expand-row"><td colspan="6"><div class="expand-grid">
    <div>
      <h4>Dados</h4>
      <div class="field-grid">
        ${campo('Nome completo', 'nome')}
        ${UI.erroNome?.id === p.id ? `<div class="erro-campo">${esc(UI.erroNome.texto)}</div>` : ''}
        ${campo('Responsável', 'responsavel')}
        ${campo('Telefone / WhatsApp', 'contato', 'tel')}
        ${campo('Data de nascimento', 'nascimento', 'date')}
        <div class="field idade-calc"><span>Idade</span><strong>${textoIdade(p)}</strong></div>
        ${naveta}
      </div>
      <label class="field espaco">Alergia / restrição médica<textarea rows="2" data-pessoa="${p.id}" data-campo="alergia">${esc(p.alergia)}</textarea></label>
      <label class="field espaco">Observações<textarea rows="2" data-pessoa="${p.id}" data-campo="observacoes">${esc(p.observacoes)}</textarea></label>
    </div>
    <div>
      <h4>Restrições de escala</h4>
      <div class="check-row">${RESTRICOES.map((r) => `<label><input type="checkbox" data-restricao="${r.id}" data-id="${p.id}"${p.restricoes.includes(r.id) ? ' checked' : ''}> ${r.rotulo}</label>`).join('')}</div>
      <div class="sub-titulo">Datas em que os pais avisaram que não pode</div>
      <div class="chip-row">${chipsDatas}</div>
      <div class="linha-add"><input type="date" class="input-solto" id="nova-data-${p.id}" aria-label="Nova data bloqueada"><button type="button" class="btn sm" data-acao="adicionar-data" data-id="${p.id}">Adicionar</button></div>
      <div class="sub-titulo">Não pode servir com</div>
      <div class="chip-row">${chipsPares}</div>
      <div class="linha-add"><select class="input-solto" id="novo-par-${p.id}" aria-label="Escolher colega"><option value="">— escolher —</option>${opcoesPar}</select><button type="button" class="btn sm" data-acao="adicionar-par" data-id="${p.id}">Adicionar</button></div>
      <div class="zona-remover">${confirmando
        ? `<div class="confirm-box">Tirar ${esc(p.nome)} do grupo? As escalas passadas continuam com o nome. <button class="btn sm danger" data-acao="confirma-remover-pessoa" data-id="${p.id}">Sim, tirar</button><button class="btn sm ghost" data-acao="cancelar">Cancelar</button></div>`
        : `<button type="button" class="btn sm danger" data-acao="remover-pessoa" data-id="${p.id}">Tirar do grupo</button>`}</div>
    </div>
  </div></td></tr>`;
}

function paginaCadastro(grupo) {
  const g = GRUPOS[grupo];
  const linhas = ativos(grupo).map((p) => {
    const aberto = UI.expandido === p.id;
    const res = resumoRestricoes(p);
    return `<tr class="clickable" data-abrir="${p.id}">
      <td><button type="button" class="roster-name-btn" aria-expanded="${aberto}">${esc(p.nome)}</button></td>
      <td class="tabular">${textoIdade(p)}</td>
      <td class="so-largo">${esc(p.responsavel || '—')}</td>
      <td>${pillStatus(p)}</td>
      <td class="so-largo">${esc(res.join(' · ') || '—')}</td>
      <td class="so-largo">${esc(p.contato || '—')}</td>
    </tr>${aberto ? ficha(p) : ''}`;
  }).join('') || `<tr><td colspan="6" class="empty">Nenhum ${g.um.toLowerCase()} cadastrado ainda.</td></tr>`;

  const inativos = S.pessoas.filter((p) => p.grupo === grupo && !p.ativo).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  const blocoInativos = inativos.length ? `<div class="inativos">
      <button type="button" class="btn ghost sm" data-acao="ver-inativos" aria-expanded="${UI.verInativos}">${UI.verInativos ? '▾' : '▸'} Fora do grupo (${inativos.length})</button>
      ${UI.verInativos ? `<div class="card lista-inativos">${inativos.map((p) => `<div class="inativo"><span>${esc(p.nome)}</span><button class="btn sm" data-acao="reativar" data-id="${p.id}">Trazer de volta</button></div>`).join('')}</div>` : ''}
    </div>` : '';

  const novo = UI.novaPessoa ? `<form class="card form-pessoa" data-form="nova-pessoa"><div class="field-grid">
      <label class="field">Nome completo<input type="text" name="nome" id="novo-nome" required></label>
      <label class="field">Responsável<input type="text" name="responsavel"></label>
    </div><div class="form-botoes"><button class="btn primary sm" type="submit">Adicionar</button><button class="btn ghost sm" type="button" data-acao="cancelar-pessoa">Cancelar</button></div></form>` : '';

  return `<div class="page-head"><div><h2 class="disp">${g.varios}</h2><div class="desc">Toque em um nome para ver e editar os dados, as restrições e as datas bloqueadas.</div></div>
      <button class="btn primary" data-acao="nova-pessoa">+ Novo ${g.um.toLowerCase()}</button></div>
    ${novo}
    <div class="card"><div class="table-wrap"><table><thead><tr>
      <th class="sem-ordem">Nome</th><th class="sem-ordem">Idade</th><th class="so-largo sem-ordem">Responsável</th><th class="sem-ordem">Status</th><th class="so-largo sem-ordem">Restrição</th><th class="so-largo sem-ordem">Contato</th>
    </tr></thead><tbody>${linhas}</tbody></table></div></div>
    ${blocoInativos}`;
}

/* ---------- histórico ---------- */
function paginaHistorico() {
  const hoje = hojeISO();
  const lista = ordenarMissas(S.missas.filter((m) => m.data < hoje && m.data.startsWith(`${UI.ano}-`) && (UI.mes === 0 || noMes(m.data, UI.ano, UI.mes)))).reverse();
  const nomes = (m, grupo) => vagasDe(m, grupo).map((id) => id && porId(id)?.nome).filter(Boolean);
  const corpo = lista.map((m) => {
    const c = nomes(m, 'coroinha');
    const a = nomes(m, 'acolito');
    return `<div class="hist-mass"><span class="d tabular">${fmtDia(m.data)}</span>
      <span class="hist-info">${esc(m.hora)} · ${diaDaSemana(m.data)}${m.evento ? ` · ${esc(m.evento)}` : ''}</span>
      <span class="names">${c.length ? esc(c.join(', ')) : '—'}${a.length ? `<br>Acólitos: ${esc(a.join(', '))}` : ''}</span></div>`;
  }).join('') || '<div class="empty">Nenhuma missa já realizada neste período.</div>';
  return `<div class="page-head"><div><h2 class="disp">Histórico</h2><div class="desc">Missas que já aconteceram, da mais recente para a mais antiga.</div></div></div>
    <div class="barra-filtros">${filtroPeriodo({ comTodos: true })}</div>
    <div class="card">${corpo}</div>`;
}

/* ---------- ajustes ---------- */
function paginaAjustes() {
  const imp = UI.importacao;
  const previa = imp ? `<div class="previa">
      <strong>${esc(imp.nomeArquivo)}</strong>
      <div>${imp.resumo.pessoas} pessoas, ${imp.resumo.missas} missas e ${imp.resumo.escalacoes} vagas preenchidas.</div>
      ${imp.resumo.ausentes?.length ? `<div>Entram como “fora do grupo”, para não sumirem do histórico: ${esc(imp.resumo.ausentes.join(', '))}.</div>` : ''}
      ${imp.resumo.ignoradas ? `<div>${imp.resumo.ignoradas} missa(s) sem data ou horário ficam de fora.</div>` : ''}
      <div class="alerta-troca">Isto apaga tudo o que está no sistema hoje e coloca estes dados no lugar.</div>
      <div class="form-botoes"><button class="btn danger sm" data-acao="confirmar-importacao">Trocar tudo por estes dados</button><button class="btn ghost sm" data-acao="cancelar-importacao">Cancelar</button></div>
    </div>` : '';
  return `<div class="page-head"><div><h2 class="disp">Ajustes</h2></div></div>
    <div class="card bloco-ajuste"><h3>Aparência</h3>${seletorTema()}<p class="dica">A tabela para os responsáveis fica sempre clara.</p></div>
    <div class="card bloco-ajuste"><h3>Cópia de segurança</h3>
      <p class="dica">Baixa tudo em um arquivo. Ele tem dados das crianças: guarde em um lugar seguro e não mande em grupos.</p>
      <button class="btn" data-acao="baixar-backup">Baixar cópia</button>
    </div>
    <div class="card bloco-ajuste"><h3>Trazer dados</h3>
      <p class="dica">Aceita o HTML do sistema antigo (“Baixar HTML atualizado”) ou uma cópia baixada aqui.</p>
      <label class="btn arquivo">Escolher arquivo<input type="file" id="arquivo-dados" accept=".html,.htm,.json" hidden></label>
      ${previa}
    </div>
    ${db.local ? '<div class="card bloco-ajuste"><p class="dica">Modo de teste: os dados ficam só neste navegador.</p></div>' : `<div class="card bloco-ajuste"><h3>Conta</h3><p class="dica">${esc(UI.emailSessao)}</p>
        <form class="form-senha" data-form="trocar-senha">
          <label class="field">Nova senha<input type="password" name="senha" autocomplete="new-password" minlength="8" required></label>
          <label class="field">Repita a nova senha<input type="password" name="repetir" autocomplete="new-password" minlength="8" required></label>
          <button class="btn primary" type="submit">Trocar senha</button>
        </form>
        <button class="btn sair" data-acao="sair">Sair</button>
      </div>`}`;
}

async function lerArquivoDeDados(arquivo) {
  try {
    const texto = await arquivo.text();
    if (arquivo.name.toLowerCase().endsWith('.json')) {
      const dados = validarBackup(JSON.parse(texto));
      UI.importacao = {
        nomeArquivo: arquivo.name, dados,
        resumo: { pessoas: dados.pessoas.filter((p) => p.ativo).length, missas: dados.missas.length, escalacoes: dados.escalacoes.length },
      };
    } else {
      const { dados, resumo } = converterEstadoAntigo(lerArquivoAntigo(texto, new DOMParser()));
      UI.importacao = { nomeArquivo: arquivo.name, dados, resumo };
    }
  } catch (e) {
    console.error(e);
    UI.importacao = null;
    toast(e.message && !(e instanceof SyntaxError) ? e.message : 'Não consegui ler este arquivo.', 'erro');
  }
  render();
}

async function confirmarImportacao() {
  const { dados } = UI.importacao;
  try {
    await fila;
    await db.substituirTudo(dados);
    UI.importacao = null;
    UI.expandido = null;
    await recarregar();
    toast('Dados importados.');
  } catch (e) {
    console.error(e);
    toast('A importação falhou e nada foi alterado.', 'erro');
  }
}

function baixarBackup() {
  const conteudo = JSON.stringify({ formato: 'escala-sao-tarcisio', versao: 1, gerado_em: new Date().toISOString(), ...S }, null, 1);
  baixar(new Blob([conteudo], { type: 'application/json' }), `backup-escala-${hojeISO()}.json`);
}

/* ---------- acesso ---------- */
function telaAcesso() {
  const m = UI.tela;
  const marca = '<div class="brand acesso-marca"><div class="eyebrow">Grupo São Tarcísio</div><h1 class="disp">Escala</h1><div class="sub">Paróquia Santa Luzia</div></div>';
  const erro = UI.erroAcesso ? `<div class="erro-acesso" role="alert">${esc(UI.erroAcesso)}</div>` : '';
  const aviso = UI.avisoAcesso ? `<div class="aviso-acesso" role="status">${esc(UI.avisoAcesso)}</div>` : '';
  let corpo = '';
  if (m === 'login') {
    corpo = `<form data-form="login">
      <label class="field">E-mail<input type="email" name="email" autocomplete="username" required></label>
      <label class="field">Senha<input type="password" name="senha" autocomplete="current-password" required></label>
      <button class="btn primary grande" type="submit">Entrar</button>
      <button class="btn ghost sm" type="button" data-acao="esqueci">Esqueci a senha</button>
    </form>`;
  } else if (m === 'esqueci') {
    corpo = `<form data-form="esqueci">
      <label class="field">E-mail<input type="email" name="email" autocomplete="username" required></label>
      <button class="btn primary grande" type="submit">Enviar link por e-mail</button>
      <button class="btn ghost sm" type="button" data-acao="voltar-login">Voltar</button>
    </form>`;
  } else if (m === 'nova-senha') {
    corpo = `<form data-form="nova-senha">
      <label class="field">Nova senha<input type="password" name="senha" autocomplete="new-password" minlength="8" required></label>
      <button class="btn primary grande" type="submit">Salvar senha</button>
    </form>`;
  } else if (m === 'sem-permissao') {
    corpo = `<p class="dica">Esta conta entrou, mas ainda não tem permissão para ver a escala.</p><button class="btn" data-acao="sair">Sair</button>`;
  } else if (m === 'nao-configurado') {
    corpo = '<p class="dica">O sistema ainda não foi ligado ao banco de dados.</p>';
  } else if (m === 'erro-carga') {
    corpo = '<p class="dica">Não consegui buscar os dados. Confira a internet.</p><button class="btn primary" data-acao="tentar-de-novo">Tentar de novo</button>';
  }
  return `<div class="tela-acesso"><div class="cartao-acesso card">${marca}${aviso}${erro}${corpo}</div></div>`;
}

async function entrarNoApp() {
  const sessao = await db.sessao();
  if (!sessao) { UI.tela = 'login'; render(); return; }
  UI.emailSessao = sessao.email || '';
  try {
    if (!(await db.souEditor())) { UI.tela = 'sem-permissao'; render(); return; }
    UI.tela = 'app';
    await recarregar();
  } catch (e) {
    console.error(e);
    UI.tela = 'erro-carga';
    render();
  }
}

/* ---------- render ---------- */
function casca(pagina) {
  const botoes = NAV.map((n) => `<button class="nav-item${UI.aba === n.id ? ' active' : ''}" data-nav="${n.id}"${UI.aba === n.id ? ' aria-current="page"' : ''}><span class="ic">${n.ic}</span>${n.rotulo}</button>`).join('');
  return `<div class="shell">
    <nav class="sidebar" aria-label="Principal">
      <div class="brand"><div class="eyebrow">Grupo São Tarcísio</div><h1 class="disp">Escala</h1><div class="sub">Paróquia Santa Luzia</div></div>
      <div class="nav">${botoes}</div>
      <div class="sidebar-foot"><div class="sync-pill"><span class="sync-dot" id="sync-dot"></span><span id="sync-label"></span></div></div>
    </nav>
    <nav class="topbar" aria-label="Principal">${botoes}</nav>
    <main class="main"><div class="content">${pagina}</div></main>
  </div>`;
}

function seletorDoFoco() {
  const el = document.activeElement;
  if (!el || el === document.body || !app.contains(el)) return null;
  if (el.id) return `#${CSS.escape(el.id)}`;
  const attrs = [...el.attributes].filter((a) => a.name.startsWith('data-'));
  if (!attrs.length) return null;
  return el.tagName.toLowerCase() + attrs.map((a) => `[${a.name}="${CSS.escape(a.value)}"]`).join('');
}

function render() {
  document.documentElement.setAttribute('data-theme', UI.tema);
  const pagina = {
    painel: paginaPainel, escalas: paginaEscalas, responsaveis: paginaResponsaveis,
    historico: paginaHistorico, ajustes: paginaAjustes,
    coroinhas: () => paginaCadastro('coroinha'), acolitos: () => paginaCadastro('acolito'),
  };
  if (UI.tela === 'carregando') { app.innerHTML = '<div class="carregando">Carregando…</div>'; return; }
  if (UI.tela !== 'app') { app.innerHTML = telaAcesso(); return; }
  if (UI.mes === 0 && UI.aba !== 'historico') UI.mes = new Date().getMonth() + 1;
  const foco = seletorDoFoco();
  const barra = document.querySelector('.topbar');
  const rolagemBarra = barra ? barra.scrollLeft : null;
  app.innerHTML = casca(pagina[UI.aba]());
  const novaBarra = document.querySelector('.topbar');
  if (rolagemBarra !== null) novaBarra.scrollLeft = rolagemBarra;
  if (foco) { const el = document.querySelector(foco); if (el) el.focus({ preventScroll: true }); }
  atualizarStatus();
  salvarUi();
}

/* ---------- eventos ---------- */
const ACOES = {
  'nova-missa': () => { UI.novaMissa = true; render(); document.querySelector('.form-missa input[name="hora"]')?.focus(); },
  'cancelar-missa': () => { UI.novaMissa = false; render(); },
  'nova-pessoa': () => { UI.novaPessoa = true; render(); document.getElementById('novo-nome')?.focus(); },
  'cancelar-pessoa': () => { UI.novaPessoa = false; render(); },
  cancelar: () => { UI.confirmar = null; render(); },
  'remover-missa': (d) => { UI.confirmar = `missa:${d.id}`; render(); },
  'confirma-remover-missa': (d) => removerMissa(d.id),
  'remover-pessoa': (d) => { UI.confirmar = `pessoa:${d.id}`; render(); },
  'confirma-remover-pessoa': (d) => definirAtivo(d.id, false),
  reativar: (d) => definirAtivo(d.id, true),
  'ver-inativos': () => { UI.verInativos = !UI.verInativos; render(); },
  'remover-data': (d) => alterarDataBloqueada(d.id, d.data, false),
  'adicionar-data': (d) => alterarDataBloqueada(d.id, document.getElementById(`nova-data-${d.id}`)?.value, true),
  'remover-par': (d) => removerPar(d.id, d.outro),
  'adicionar-par': (d) => adicionarPar(d.id, document.getElementById(`novo-par-${d.id}`)?.value),
  'ir-missa': (d) => {
    UI.aba = 'escalas';
    render();
    document.getElementById(`m-${d.id}`)?.scrollIntoView({ block: 'start' });
  },
  'salvar-imagem': () => salvarImagem(),
  'baixar-backup': () => baixarBackup(),
  'confirmar-importacao': () => confirmarImportacao(),
  'cancelar-importacao': () => { UI.importacao = null; render(); },
  sair: async () => { await db.sair(); S.pessoas = []; S.pares = []; S.missas = []; S.escalacoes = []; UI.tela = 'login'; render(); },
  esqueci: () => { UI.tela = 'esqueci'; UI.erroAcesso = ''; UI.avisoAcesso = ''; render(); },
  'voltar-login': () => { UI.tela = 'login'; UI.erroAcesso = ''; UI.avisoAcesso = ''; render(); },
  'tentar-de-novo': () => entrarNoApp(),
};

app.addEventListener('click', (e) => {
  const t = e.target;
  const nav = t.closest('[data-nav]');
  if (nav) {
    UI.aba = nav.dataset.nav;
    UI.expandido = null; UI.confirmar = null; UI.novaMissa = false; UI.novaPessoa = false;
    render();
    scrollTo(0, 0);
    document.querySelector('.topbar .nav-item.active')?.scrollIntoView({ inline: 'center', block: 'nearest' });
    return;
  }
  const acao = t.closest('[data-acao]');
  if (acao) { ACOES[acao.dataset.acao]?.(acao.dataset); return; }
  const grupo = t.closest('[data-grupo]');
  if (grupo) { UI.grupo = grupo.dataset.grupo; UI.ordem = { col: 'nome', dir: 1 }; UI.novaMissa = false; render(); return; }
  const tema = t.closest('[data-tema]');
  if (tema) { UI.tema = tema.dataset.tema; render(); return; }
  const cor = t.closest('[data-cor]');
  if (cor) { alterarMissa(cor.dataset.id, 'cor', cor.dataset.cor); return; }
  const ordenar = t.closest('[data-ordenar]');
  if (ordenar) {
    const col = ordenar.dataset.ordenar;
    UI.ordem = UI.ordem.col === col ? { col, dir: -UI.ordem.dir } : { col, dir: 1 };
    render();
    return;
  }
  const abrir = t.closest('[data-abrir]');
  if (abrir) { UI.expandido = UI.expandido === abrir.dataset.abrir ? null : abrir.dataset.abrir; UI.confirmar = null; UI.erroNome = null; render(); }
});

app.addEventListener('change', (e) => {
  const t = e.target;
  const d = t.dataset;
  if (d.filtro) { UI[d.filtro] = Number(t.value); UI.novaMissa = false; render(); return; }
  if (d.vaga) { definirVaga(d.vaga, UI.grupo, Number(d.posicao), t.value); return; }
  if (d.vagasAcolitos) { alterarVagasAcolitos(d.vagasAcolitos, t.value); return; }
  if (d.missa) { alterarMissa(d.missa, d.campo, t.value); return; }
  if (d.pessoa) { alterarPessoa(d.pessoa, d.campo, t.value); return; }
  if (d.restricao) { alternarRestricao(d.id, d.restricao, t.checked); return; }
  if (t.id === 'arquivo-dados' && t.files[0]) lerArquivoDeDados(t.files[0]);
});

app.addEventListener('input', (e) => {
  if (e.target.id !== 'busca') return;
  UI.busca = e.target.value;
  // Só troca as linhas: redesenhar a página fecharia o teclado do celular.
  const temp = document.createElement('div');
  temp.innerHTML = paginaPainel();
  document.getElementById('painel-corpo').innerHTML = temp.querySelector('#painel-corpo').innerHTML;
});

app.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const v = Object.fromEntries(new FormData(f));
  const tipo = f.dataset.form;
  if (tipo === 'nova-missa') { adicionarMissa(v.data, v.hora, v.local); return; }
  if (tipo === 'nova-pessoa') { adicionarPessoa(UI.aba === 'acolitos' ? 'acolito' : 'coroinha', v.nome, v.responsavel); return; }
  const botao = f.querySelector('[type="submit"]');
  if (tipo === 'trocar-senha') {
    if (v.senha !== v.repetir) { toast('As duas senhas estão diferentes.', 'erro'); return; }
    botao.disabled = true;
    try {
      await db.trocarSenha(v.senha);
      f.reset();
      toast('Senha trocada.');
    } catch (err) {
      console.error(err);
      toast('Não consegui trocar a senha. Use pelo menos 8 caracteres e uma senha diferente da atual.', 'erro');
    }
    botao.disabled = false;
    return;
  }
  botao.disabled = true;
  UI.erroAcesso = '';
  try {
    if (tipo === 'login') {
      await db.entrar(v.email.trim(), v.senha);
      await entrarNoApp();
    } else if (tipo === 'esqueci') {
      await db.esqueciSenha(v.email.trim());
      UI.tela = 'login';
      UI.avisoAcesso = 'Se esse e-mail tiver acesso, o link para trocar a senha chega em alguns minutos.';
      render();
    } else if (tipo === 'nova-senha') {
      await db.trocarSenha(v.senha);
      UI.avisoAcesso = '';
      toast('Senha trocada.');
      await entrarNoApp();
    }
  } catch (err) {
    console.error(err);
    const invalido = /invalid login/i.test(err.message || '');
    UI.erroAcesso = invalido ? 'E-mail ou senha incorretos.' : tipo === 'nova-senha' ? 'Não consegui salvar a senha. Use pelo menos 8 caracteres e uma senha diferente da anterior.' : 'Não consegui falar com o servidor. Confira a internet e tente de novo.';
    render();
  }
});

// Celular e computador usam o mesmo banco: ao voltar para a aba, busca o que mudou no outro aparelho.
let saiuEm = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { saiuEm = Date.now(); return; }
  const editando = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
  if (UI.tela === 'app' && !db.local && !pendentes && !editando && Date.now() - saiuEm > 30000) recarregar().catch(console.error);
});

/* ---------- início ---------- */
(async function iniciar() {
  lerUi();
  if (!db) { UI.tela = 'nao-configurado'; render(); return; }
  db.aoMudarAcesso((evento) => {
    if (evento === 'PASSWORD_RECOVERY') { UI.tela = 'nova-senha'; UI.erroAcesso = ''; render(); }
  });
  await entrarNoApp();
}());
