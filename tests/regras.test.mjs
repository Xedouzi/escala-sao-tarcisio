import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  idade, restricaoQueBloqueia, avisosDaMissa, converterEstadoAntigo, montarBlocos, calcularSpans,
  diaDaSemana, juntarNomes, parOrdenado, vagasAcolitosPadrao, validarBackup, nomeNoOutroGrupo,
  fimDeSemana, outrasNoFimDeSemana,
} from '../js/regras.js';

const missa = (data, hora) => ({ data, hora });
const pessoa = (id, nome, extra = {}) => ({ id, nome, restricoes: [], datas_bloqueadas: [], naveta: null, ...extra });

test('idade só avança depois do aniversário', () => {
  assert.equal(idade('2012-11-10', '2026-11-09'), 13);
  assert.equal(idade('2012-11-10', '2026-11-10'), 14);
  assert.equal(idade('2012-02-29', '2026-03-01'), 14);
  assert.equal(idade('', '2026-01-01'), null);
  assert.equal(idade('2030-01-01', '2026-01-01'), null);
});

test('as cinco restrições pegam só os horários certos', () => {
  const casos = [
    ['semana', '2026-11-02', '09:00', true], ['semana', '2026-11-26', '19:30', true],
    ['semana', '2026-11-06', '19:30', false], ['semana', '2026-11-07', '19:00', false],
    ['sexta', '2026-11-06', '19:30', true], ['sexta', '2026-11-05', '19:30', false],
    ['sabado_noite', '2026-11-07', '19:00', true], ['sabado_noite', '2026-11-07', '15:00', false],
    ['domingo_manha', '2026-11-08', '08:00', true], ['domingo_manha', '2026-11-08', '10:00', true], ['domingo_manha', '2026-11-08', '19:00', false],
    ['domingo_noite', '2026-11-08', '19:00', true], ['domingo_noite', '2026-11-08', '10:00', false],
  ];
  for (const [r, data, hora, esperado] of casos) {
    assert.equal(restricaoQueBloqueia({ restricoes: [r] }, missa(data, hora)) === r, esperado, `${r} ${data} ${hora}`);
  }
});

test('avisos da missa', () => {
  const a = pessoa('a', 'Ana', { restricoes: ['domingo_manha'] });
  const b = pessoa('b', 'Bia', { datas_bloqueadas: ['2026-11-08'] });
  const c = pessoa('c', 'Caio', { naveta: 'nao' });
  const d = pessoa('d', 'Duda', { naveta: 'sim' });
  const e = pessoa('e', 'Enzo', { naveta: 'a_confirmar' });
  const pessoas = [a, b, c, d, e];
  const m = missa('2026-11-08', '08:00');
  const tipos = (vagas, pares = []) => avisosDaMissa({ missa: m, grupo: 'coroinha', vagas, pessoas, pares }).map((x) => x.tipo);
  assert.deepEqual(tipos(['a', null, null, null]), ['restricao']);
  assert.deepEqual(tipos(['b', null, null, null]), ['data']);
  assert.deepEqual(tipos(['c', 'c', null, null]), ['repetido']);
  assert.deepEqual(tipos(['c', 'd', null, null], [{ pessoa_a: 'c', pessoa_b: 'd' }]), ['par']);
  assert.deepEqual(tipos(['d', 'c', 'e', null]), [], 'sem 4ª vaga não tem aviso de naveta');
  assert.deepEqual(tipos(['d', null, null, 'c']), ['naveta']);
  assert.deepEqual(tipos(['d', null, null, 'e']), ['naveta']);
  assert.deepEqual(tipos(['c', null, null, 'd']), []);
  const acolito = avisosDaMissa({ missa: m, grupo: 'acolito', vagas: ['d', null, null, 'c'], pessoas, pares: [] });
  assert.deepEqual(acolito, [], 'naveta só vale para coroinha');
});

test('sábado e o domingo seguinte são o mesmo fim de semana', () => {
  assert.equal(fimDeSemana('2026-11-28'), '2026-11-28');
  assert.equal(fimDeSemana('2026-11-29'), '2026-11-28');
  assert.equal(fimDeSemana('2026-11-01'), '2026-10-31', 'domingo no começo do mês volta para o sábado do mês anterior');
  assert.equal(fimDeSemana('2026-11-27'), null);
  assert.equal(fimDeSemana('2026-11-30'), null);
});

test('coroinha só serve em uma missa por fim de semana', () => {
  const ana = pessoa('a', 'Ana');
  const sab = { id: 's', data: '2026-11-28', hora: '19:00' };
  const dom8 = { id: 'd8', data: '2026-11-29', hora: '08:00' };
  const dom19 = { id: 'd19', data: '2026-11-29', hora: '19:00' };
  const proxSab = { id: 'ps', data: '2026-12-05', hora: '19:00' };
  const sexta = { id: 'sx', data: '2026-11-27', hora: '19:30' };
  const todas = { s: ['a', null, null, null], d8: [null, null, null, null], d19: [null, 'a', null, null], ps: ['a', null, null, null], sx: ['a', null, null, null] };
  const outrasDe = (m) => [sab, dom8, dom19, proxSab, sexta].filter((o) => o.id !== m.id).map((o) => ({ missa: o, vagas: todas[o.id] }));

  assert.deepEqual(outrasNoFimDeSemana('a', sab, outrasDe(sab)).map((m) => m.id), ['d19']);
  assert.deepEqual(outrasNoFimDeSemana('a', dom8, outrasDe(dom8)).map((m) => m.id), ['s', 'd19'], 'mostra onde já está, para não escalar de novo');
  assert.deepEqual(outrasNoFimDeSemana('a', proxSab, outrasDe(proxSab)), [], 'outro fim de semana não conta');
  assert.deepEqual(outrasNoFimDeSemana('a', sexta, outrasDe(sexta)), [], 'sexta não entra no fim de semana');

  const avisos = avisosDaMissa({ missa: sab, grupo: 'coroinha', vagas: todas.s, pessoas: [ana], pares: [], outras: outrasDe(sab) });
  assert.deepEqual(avisos.map((x) => x.tipo), ['fim_de_semana']);
  assert.equal(avisos[0].texto, 'Ana já está escalado neste fim de semana: dom 19:00');
  const acolito = avisosDaMissa({ missa: sab, grupo: 'acolito', vagas: todas.s, pessoas: [ana], pares: [], outras: outrasDe(sab) });
  assert.deepEqual(acolito, [], 'a regra vale só para coroinha');
});

test('converter o sistema antigo', () => {
  let n = 0;
  const { dados, resumo } = converterEstadoAntigo({
    roster: [
      { nome: 'Ana', responsavel: 'Mãe', naveta: 'Sim', obs_cadastro: 'obs', datas_bloqueadas: ['2026-11-08', '2026-11-08'], regras_recorrentes: ['Domingo 10h', 'Domingo manhã'], restricoes_pessoas: ['Bia'] },
      { nome: 'Bia', naveta: '', datas_bloqueadas: [], regras_recorrentes: ['Sexta'], restricoes_pessoas: ['Ana'] },
    ],
    months: {
      Novembro: [
        { data: '2026-11-08', dia: 'Domingo', hora: '08:00', local: 'Paróquia', coroinhas: ['Ana', null, 'Bia', 'Ana'], evento: 'Festa', observacao: null, cor: 'roxo' },
        { data: '', hora: '', coroinhas: [null, null, null, null] },
      ],
    },
    agosto: [{ data: '2026-08-01', hora: '19:00', coroinhas: ['Lucas', 'Bia'] }],
  }, () => `id${++n}`);
  assert.equal(resumo.pessoas, 2);
  assert.equal(resumo.missas, 2);
  assert.equal(resumo.ignoradas, 1);
  assert.deepEqual(resumo.ausentes, ['Lucas']);
  const ana = dados.pessoas.find((p) => p.nome === 'Ana');
  assert.deepEqual(ana.restricoes, ['domingo_manha']);
  assert.deepEqual(ana.datas_bloqueadas, ['2026-11-08']);
  assert.equal(ana.naveta, 'sim');
  assert.equal(ana.observacoes, 'obs');
  assert.equal(dados.pessoas.find((p) => p.nome === 'Bia').naveta, null);
  assert.equal(dados.pessoas.find((p) => p.nome === 'Lucas').ativo, false);
  assert.equal(dados.pares.length, 1, 'o par vem dos dois lados, mas só grava uma vez');
  assert.ok(dados.pares[0].pessoa_a < dados.pares[0].pessoa_b);
  assert.equal(dados.escalacoes.filter((e) => e.missa_id === dados.missas[0].id).length, 3);
  assert.equal(dados.missas[0].cor, 'roxo');
  assert.equal(dados.missas[0].vagas_acolitos, 7);
  assert.throws(() => converterEstadoAntigo({}));
});

test('sábado e domingo seguidos ficam no mesmo bloco', () => {
  const blocos = montarBlocos([missa('2026-11-08', '08:00'), missa('2026-11-07', '19:00'), missa('2026-11-06', '19:30'), missa('2026-11-08', '19:00'), missa('2026-11-14', '19:00')]);
  assert.deepEqual(blocos.map((b) => b.map((d) => d.data)), [['2026-11-06'], ['2026-11-07', '2026-11-08'], ['2026-11-14']]);
});

test('células iguais são mescladas, e nota vazia nunca', () => {
  assert.deepEqual(calcularSpans(['a', 'a', 'b'], (x) => x), [2, null, 1]);
  assert.deepEqual(calcularSpans(['', '', 'b'], (x) => x, { soPreenchidas: true }), [1, 1, 1]);
});

test('a mesma pessoa não fica nos dois grupos', () => {
  const pessoas = [
    { id: '1', grupo: 'coroinha', nome: 'João Pedro', ativo: true },
    { id: '2', grupo: 'acolito', nome: 'Ana Lima', ativo: false },
  ];
  assert.equal(nomeNoOutroGrupo(pessoas, 'acolito', ' joao pedro ').id, '1');
  assert.equal(nomeNoOutroGrupo(pessoas, 'coroinha', 'João Pedro'), null, 'o próprio grupo não conta');
  assert.equal(nomeNoOutroGrupo(pessoas, 'coroinha', 'Ana Lima'), null, 'quem saiu do outro grupo pode entrar');
  assert.equal(nomeNoOutroGrupo(pessoas, 'acolito', 'João Pedro', '1'), null);
});

test('utilitários', () => {
  assert.equal(diaDaSemana('2026-11-08'), 'Domingo');
  assert.equal(juntarNomes(['A', 'B', 'C']), 'A, B e C');
  assert.deepEqual(parOrdenado('z', 'a'), ['a', 'z']);
  assert.equal(vagasAcolitosPadrao('2026-11-07'), 7);
  assert.equal(vagasAcolitosPadrao('2026-11-05'), 0);
  assert.throws(() => validarBackup({ formato: 'outro' }));
});
