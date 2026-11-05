// Duas implementações da mesma interface: Supabase em produção, localStorage só na máquina de quem desenvolve.

const hora = (h) => (h ? h.slice(0, 5) : h);
const CHAVE_LOCAL = 'escala-dados-local';

function criarDadosLocal() {
  const ler = () => {
    try { return JSON.parse(localStorage.getItem(CHAVE_LOCAL)) || vazio(); } catch { return vazio(); }
  };
  const vazio = () => ({ pessoas: [], pares: [], missas: [], escalacoes: [] });
  const gravar = (fn) => { const d = ler(); fn(d); localStorage.setItem(CHAVE_LOCAL, JSON.stringify(d)); };
  const upsert = (lista, item) => { const i = lista.findIndex((x) => x.id === item.id); if (i >= 0) lista[i] = item; else lista.push(item); };
  return {
    local: true,
    sessao: async () => ({ email: 'modo local' }),
    souEditor: async () => true,
    aoMudarAcesso: () => {},
    sair: async () => {},
    carregar: async () => ler(),
    salvarPessoa: async (p) => gravar((d) => upsert(d.pessoas, p)),
    salvarMissa: async (m) => gravar((d) => upsert(d.missas, m)),
    removerMissa: async (id) => gravar((d) => {
      d.missas = d.missas.filter((m) => m.id !== id);
      d.escalacoes = d.escalacoes.filter((e) => e.missa_id !== id);
    }),
    definirVaga: async (missa_id, grupo, posicao, pessoa_id) => gravar((d) => {
      d.escalacoes = d.escalacoes.filter((e) => !(e.missa_id === missa_id && e.grupo === grupo && e.posicao === posicao));
      if (pessoa_id) d.escalacoes.push({ missa_id, grupo, posicao, pessoa_id });
    }),
    removerVagasDesde: async (missa_id, grupo, posicao) => gravar((d) => {
      d.escalacoes = d.escalacoes.filter((e) => !(e.missa_id === missa_id && e.grupo === grupo && e.posicao >= posicao));
    }),
    adicionarPar: async (pessoa_a, pessoa_b) => gravar((d) => { d.pares.push({ pessoa_a, pessoa_b }); }),
    removerPar: async (pessoa_a, pessoa_b) => gravar((d) => {
      d.pares = d.pares.filter((p) => !(p.pessoa_a === pessoa_a && p.pessoa_b === pessoa_b));
    }),
    substituirTudo: async (dados) => { localStorage.setItem(CHAVE_LOCAL, JSON.stringify(dados)); },
  };
}

function criarDadosSupabase({ url, chave }) {
  const sb = window.supabase.createClient(url, chave, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  const conferir = ({ data, error }) => { if (error) throw error; return data; };

  // O PostgREST devolve no máximo 1000 linhas por vez, e a escala cresce todo mês.
  async function todas(tabela, colunas = '*') {
    const linhas = [];
    for (let de = 0; ; de += 1000) {
      const parte = conferir(await sb.from(tabela).select(colunas).order(tabela === 'escalacoes' ? 'missa_id' : tabela === 'pares' ? 'pessoa_a' : 'id').range(de, de + 999));
      linhas.push(...parte);
      if (parte.length < 1000) return linhas;
    }
  }

  return {
    local: false,
    sessao: async () => {
      const { data: { session } } = await sb.auth.getSession();
      return session ? { email: session.user.email } : null;
    },
    souEditor: async () => conferir(await sb.from('editores').select('user_id').limit(1)).length > 0,
    entrar: async (email, senha) => { const { error } = await sb.auth.signInWithPassword({ email, password: senha }); if (error) throw error; },
    sair: async () => { await sb.auth.signOut({ scope: 'local' }); },
    esqueciSenha: async (email) => {
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
      if (error) throw error;
    },
    trocarSenha: async (senha) => { const { error } = await sb.auth.updateUser({ password: senha }); if (error) throw error; },
    aoMudarAcesso: (fn) => sb.auth.onAuthStateChange((evento) => {
      // O Supabase pede para não fazer outra chamada dentro deste aviso; o setTimeout tira a resposta dali.
      setTimeout(() => fn(evento), 0);
    }),
    carregar: async () => {
      const [pessoas, pares, missas, escalacoes] = await Promise.all([
        todas('pessoas'), todas('pares'), todas('missas'), todas('escalacoes'),
      ]);
      return { pessoas, pares, missas: missas.map((m) => ({ ...m, hora: hora(m.hora) })), escalacoes };
    },
    salvarPessoa: async (p) => { conferir(await sb.from('pessoas').upsert(p)); },
    salvarMissa: async (m) => { conferir(await sb.from('missas').upsert(m)); },
    removerMissa: async (id) => { conferir(await sb.from('missas').delete().eq('id', id)); },
    definirVaga: async (missa_id, grupo, posicao, pessoa_id) => {
      if (pessoa_id) conferir(await sb.from('escalacoes').upsert({ missa_id, grupo, posicao, pessoa_id }));
      else conferir(await sb.from('escalacoes').delete().match({ missa_id, grupo, posicao }));
    },
    removerVagasDesde: async (missa_id, grupo, posicao) => {
      conferir(await sb.from('escalacoes').delete().match({ missa_id, grupo }).gte('posicao', posicao));
    },
    adicionarPar: async (pessoa_a, pessoa_b) => { conferir(await sb.from('pares').upsert({ pessoa_a, pessoa_b })); },
    removerPar: async (pessoa_a, pessoa_b) => { conferir(await sb.from('pares').delete().match({ pessoa_a, pessoa_b })); },
    substituirTudo: async (dados) => { conferir(await sb.rpc('importar_dados', { dados })); },
  };
}

export function criarDados(config) {
  if (config.url && config.chave) return criarDadosSupabase(config);
  // Sem banco configurado, só abre na própria máquina: publicado, nunca grava dado de criança no navegador.
  if (['localhost', '127.0.0.1'].includes(location.hostname)) return criarDadosLocal();
  return null;
}
