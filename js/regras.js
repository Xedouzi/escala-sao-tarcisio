// Regras do negócio, sem tela e sem banco, para poderem ser testadas com `node --test`.

export const GRUPOS = {
  coroinha: { um: 'Coroinha', varios: 'Coroinhas' },
  acolito: { um: 'Acólito', varios: 'Acólitos' },
};
export const VAGAS_COROINHA = 4;
export const POSICAO_NAVETEIRO = 3;
export const LOCAL_PADRAO = 'Paróquia Santa Luzia';

export const RESTRICOES = [
  { id: 'semana', rotulo: 'Missas de semana (segunda a quinta)' },
  { id: 'sexta', rotulo: 'Sexta-feira' },
  { id: 'sabado_noite', rotulo: 'Sábado à noite' },
  { id: 'domingo_manha', rotulo: 'Domingo de manhã (8h e 10h)' },
  { id: 'domingo_noite', rotulo: 'Domingo à noite' },
];
const ROTULO_RESTRICAO = Object.fromEntries(RESTRICOES.map((r) => [r.id, r.rotulo]));

export const CORES = ['verde', 'roxo', 'azul', 'dourado', 'preto', 'vermelho', 'rosa'];
export const COR_ROTULO = {
  verde: 'Verde',
  roxo: 'Roxo: solene com 4 coroinhas',
  azul: 'Azul',
  dourado: 'Dourado',
  preto: 'Preto',
  vermelho: 'Vermelho',
  rosa: 'Rosa: solene sem precisar de 4',
};

export const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const DIAS = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];

const numeroDoDia = (iso) => {
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d)).getUTCDay();
};
export const diaDaSemana = (iso) => DIAS[numeroDoDia(iso)];
export const fmtDia = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
export const fmtData = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
export const hojeISO = (agora = new Date()) => {
  const p = (n) => String(n).padStart(2, '0');
  return `${agora.getFullYear()}-${p(agora.getMonth() + 1)}-${p(agora.getDate())}`;
};
export const noMes = (iso, ano, mes) => iso.startsWith(`${ano}-${String(mes).padStart(2, '0')}-`);

export function idade(nascimento, hoje = hojeISO()) {
  if (!nascimento) return null;
  const [an, mn, dn] = nascimento.split('-').map(Number);
  const [ah, mh, dh] = hoje.split('-').map(Number);
  const anos = ah - an - (mh < mn || (mh === mn && dh < dn) ? 1 : 0);
  return anos >= 0 ? anos : null;
}

export function restricaoQueBloqueia(pessoa, missa) {
  const dia = numeroDoDia(missa.data);
  return (pessoa.restricoes || []).find((r) => {
    if (r === 'semana') return dia >= 1 && dia <= 4;
    if (r === 'sexta') return dia === 5;
    if (r === 'sabado_noite') return dia === 6 && missa.hora >= '18:00';
    if (r === 'domingo_manha') return dia === 0 && missa.hora < '12:00';
    if (r === 'domingo_noite') return dia === 0 && missa.hora >= '18:00';
    return false;
  }) || null;
}

export const dataBloqueada = (pessoa, missa) => (pessoa.datas_bloqueadas || []).includes(missa.data);
export const temImpedimento = (pessoa, missa) => dataBloqueada(pessoa, missa) || !!restricaoQueBloqueia(pessoa, missa);

// Sábado e o domingo seguinte são um fim de semana só. Devolve o sábado, ou null em dia de semana.
export function fimDeSemana(iso) {
  const dia = numeroDoDia(iso);
  if (dia === 6) return iso;
  if (dia !== 0) return null;
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d - 1)).toISOString().slice(0, 10);
}

const DIA_CURTO = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
export const rotuloCurto = (m) => `${DIA_CURTO[numeroDoDia(m.data)]} ${m.hora}`;

// Coroinha serve em uma missa só por fim de semana. `outras` traz as outras missas com as vagas de cada uma.
export function outrasNoFimDeSemana(pessoaId, missa, outras) {
  const fds = fimDeSemana(missa.data);
  if (!fds) return [];
  return ordenarMissas(outras
    .filter((o) => o.missa.id !== missa.id && fimDeSemana(o.missa.data) === fds && o.vagas.includes(pessoaId))
    .map((o) => o.missa));
}

export const parOrdenado = (a, b) => (a < b ? [a, b] : [b, a]);
export const naoPodemJuntos = (pares, a, b) => {
  const [x, y] = parOrdenado(a, b);
  return pares.some((p) => p.pessoa_a === x && p.pessoa_b === y);
};

// `vagas` é a lista de ids por posição, com null nas vagas vazias.
// `outras` são as outras missas do mesmo grupo, cada uma com suas vagas, para achar quem já serve no fim de semana.
export function avisosDaMissa({ missa, grupo, vagas, pessoas, pares, outras = [] }) {
  const porId = (id) => pessoas.find((p) => p.id === id);
  const avisos = [];
  const marcar = (tipo, texto, ids) => avisos.push({ tipo, texto, pessoas: ids });

  const preenchidos = [...new Set(vagas.filter(Boolean))];
  for (const id of preenchidos) {
    const p = porId(id);
    if (!p) continue;
    if (dataBloqueada(p, missa)) marcar('data', `${p.nome}: os pais avisaram que não pode nesta data`, [id]);
    const r = restricaoQueBloqueia(p, missa);
    if (r) marcar('restricao', `${p.nome}: restrição em ${ROTULO_RESTRICAO[r].toLowerCase()}`, [id]);
    if (vagas.filter((v) => v === id).length > 1) marcar('repetido', `${p.nome} está repetido nesta missa`, [id]);
    if (grupo === 'coroinha') {
      const ja = outrasNoFimDeSemana(id, missa, outras);
      if (ja.length) marcar('fim_de_semana', `${p.nome} já está escalado neste fim de semana: ${juntarNomes(ja.map(rotuloCurto))}`, [id]);
    }
  }
  for (let i = 0; i < preenchidos.length; i++) {
    for (let j = i + 1; j < preenchidos.length; j++) {
      const [a, b] = [preenchidos[i], preenchidos[j]];
      if (naoPodemJuntos(pares, a, b) && porId(a) && porId(b)) {
        marcar('par', `Não podem servir juntos: ${porId(a).nome} e ${porId(b).nome}`, [a, b]);
      }
    }
  }
  if (grupo === 'coroinha') {
    const n = porId(vagas[POSICAO_NAVETEIRO]);
    if (n && n.naveta !== 'sim') {
      marcar('naveta', n.naveta === 'nao'
        ? `Naveteiro: ${n.nome} não sabe naveta`
        : `Naveteiro: falta confirmar se ${n.nome} sabe naveta`, [n.id]);
    }
  }
  return avisos;
}

const chaveDeNome = (s) => s.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

// Coroinha só pode ser coroinha e acólito só pode ser acólito. Quem saiu de um grupo pode entrar no outro.
export const nomeNoOutroGrupo = (pessoas, grupo, nome, ignorarId = null) => pessoas.find((p) => (
  p.grupo !== grupo && p.ativo && p.id !== ignorarId && chaveDeNome(p.nome) === chaveDeNome(nome)
)) || null;

export const vagasAcolitosPadrao =(data) => ([0, 6].includes(numeroDoDia(data)) ? 7 : 0);
export const juntarNomes = (nomes) => (nomes.length < 2 ? nomes.join('') : `${nomes.slice(0, -1).join(', ')} e ${nomes[nomes.length - 1]}`);
export const ordenarMissas = (lista) => lista.slice().sort((a, b) => (a.data + a.hora).localeCompare(b.data + b.hora));

function ehDiaSeguinte(d1, d2) {
  const t = (s) => { const [a, m, d] = s.split('-').map(Number); return Date.UTC(a, m - 1, d); };
  return t(d2) - t(d1) === 86400000;
}

// Agrupa sábado e domingo seguidos no mesmo bloco, como a tabela enviada aos pais.
export function montarBlocos(missas) {
  const dias = [];
  for (const m of ordenarMissas(missas)) {
    const ultimo = dias[dias.length - 1];
    if (ultimo && ultimo.data === m.data) ultimo.missas.push(m);
    else dias.push({ data: m.data, missas: [m] });
  }
  const blocos = [];
  for (let i = 0; i < dias.length; i++) {
    const proximo = dias[i + 1];
    if (numeroDoDia(dias[i].data) === 6 && proximo && numeroDoDia(proximo.data) === 0 && ehDiaSeguinte(dias[i].data, proximo.data)) {
      blocos.push([dias[i], proximo]);
      i++;
    } else {
      blocos.push([dias[i]]);
    }
  }
  return blocos;
}

export function calcularSpans(linhas, chave, { soPreenchidas = false } = {}) {
  const spans = linhas.map(() => null);
  for (let i = 0; i < linhas.length;) {
    const k = chave(linhas[i]);
    if (soPreenchidas && !k) { spans[i] = 1; i++; continue; }
    let j = i + 1;
    while (j < linhas.length && chave(linhas[j]) === k) j++;
    spans[i] = j - i;
    i = j;
  }
  return spans;
}

export const textoDaNota = (m) => [m.evento, m.observacao].filter(Boolean).join(' — ');

/* ---------- importação do arquivo antigo ---------- */

const RESTRICAO_ANTIGA = { 'Domingo manhã': 'domingo_manha', Sexta: 'sexta', 'Domingo 10h': 'domingo_manha' };
const NAVETA_ANTIGA = { Sim: 'sim', 'Não': 'nao', 'A confirmar': 'a_confirmar' };
const dataValida = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const horaValida = (s) => typeof s === 'string' && /^\d{2}:\d{2}/.test(s);

export function lerArquivoAntigo(html, parser) {
  const doc = parser.parseFromString(html, 'text/html');
  const el = doc.getElementById('state-data');
  if (!el) throw new Error('Este arquivo não é o HTML do sistema antigo.');
  return JSON.parse(el.textContent);
}

export function converterEstadoAntigo(antigo, gerarId = () => crypto.randomUUID()) {
  if (!antigo || !Array.isArray(antigo.roster) || !antigo.months) throw new Error('O arquivo não tem os dados esperados.');
  const pessoas = [];
  const porNome = new Map();
  const chave = (n) => n.trim().toLowerCase();

  for (const p of antigo.roster) {
    const nome = (p.nome || '').trim();
    if (!nome || porNome.has(chave(nome))) continue;
    const pessoa = {
      id: gerarId(),
      grupo: 'coroinha',
      nome,
      responsavel: p.responsavel || '',
      contato: p.contato || '',
      nascimento: dataValida(p.nascimento) ? p.nascimento : null,
      alergia: p.alergia || '',
      naveta: NAVETA_ANTIGA[p.naveta] || null,
      observacoes: p.obs_cadastro || '',
      restricoes: [...new Set((p.regras_recorrentes || []).map((r) => RESTRICAO_ANTIGA[r]).filter(Boolean))],
      datas_bloqueadas: [...new Set((p.datas_bloqueadas || []).filter(dataValida))].sort(),
      ativo: true,
    };
    pessoas.push(pessoa);
    porNome.set(chave(nome), pessoa);
  }

  const ausentes = new Set();
  const garantirPessoa = (nome) => {
    const k = chave(nome);
    if (!porNome.has(k)) {
      // Escalado no passado, mas já fora do cadastro: entra inativo para o histórico não perder o nome.
      const pessoa = { id: gerarId(), grupo: 'coroinha', nome: nome.trim(), responsavel: '', contato: '', nascimento: null, alergia: '', naveta: null, observacoes: '', restricoes: [], datas_bloqueadas: [], ativo: false };
      pessoas.push(pessoa);
      porNome.set(k, pessoa);
      ausentes.add(nome.trim());
    }
    return porNome.get(k);
  };

  const pares = new Map();
  for (const p of antigo.roster) {
    const a = porNome.get(chave(p.nome || ''));
    for (const outro of p.restricoes_pessoas || []) {
      const b = porNome.get(chave(outro));
      if (!a || !b || a.id === b.id) continue;
      const [x, y] = parOrdenado(a.id, b.id);
      pares.set(`${x}|${y}`, { pessoa_a: x, pessoa_b: y });
    }
  }

  const listas = [...Object.values(antigo.months), antigo.agosto || []];
  const missas = [];
  const escalacoes = [];
  let ignoradas = 0;
  for (const lista of listas) {
    for (const m of lista) {
      if (!dataValida(m.data) || !horaValida(m.hora)) { ignoradas++; continue; }
      const missa = {
        id: gerarId(),
        data: m.data,
        hora: m.hora.slice(0, 5),
        local: m.local || LOCAL_PADRAO,
        evento: m.evento || null,
        observacao: m.observacao || null,
        cor: CORES.includes(m.cor) ? m.cor : null,
        vagas_acolitos: vagasAcolitosPadrao(m.data),
      };
      missas.push(missa);
      (m.coroinhas || []).slice(0, VAGAS_COROINHA).forEach((nome, posicao) => {
        if (nome) escalacoes.push({ missa_id: missa.id, grupo: 'coroinha', posicao, pessoa_id: garantirPessoa(nome).id });
      });
    }
  }

  return {
    dados: { pessoas, pares: [...pares.values()], missas, escalacoes },
    resumo: {
      pessoas: pessoas.filter((p) => p.ativo).length,
      missas: missas.length,
      escalacoes: escalacoes.length,
      ausentes: [...ausentes],
      ignoradas,
    },
  };
}

export function validarBackup(b) {
  if (!b || b.formato !== 'escala-sao-tarcisio' || !['pessoas', 'pares', 'missas', 'escalacoes'].every((k) => Array.isArray(b[k]))) {
    throw new Error('Este arquivo não é um backup do sistema.');
  }
  return { pessoas: b.pessoas, pares: b.pares, missas: b.missas, escalacoes: b.escalacoes };
}
