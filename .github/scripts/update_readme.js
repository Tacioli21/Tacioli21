#!/usr/bin/env node
/*
 * Atualiza as seções automáticas do README (projetos por área, linguagens e total).
 *
 * Fontes:
 *   projetos.json -> catálogo curado (nome, área, tecnologia, descrição, privado ou não)
 *   API do GitHub -> repositórios públicos; um repo público que não está no catálogo entra
 *                    sozinho, e a área vem das topics (ciberseguranca / desenvolvimento / games).
 * Repositórios privados aparecem sem link (quem visita não teria acesso).
 * Sem dependências: roda com o Node que já vem no GitHub Actions (>= 18).
 */
const fs = require('fs');

const USER = process.env.GH_USER || 'Tacioli21';
const TOKEN = process.env.GITHUB_TOKEN || '';
const README = process.env.README_PATH || 'README.md';
const CATALOGO = process.env.CATALOGO_PATH || 'projetos.json';
// repositório que funciona como "pasta" de cada área (fica fora das tabelas)
const HUBS = { ciberseguranca: 'Ciberseguranca', desenvolvimento: 'Desenvolvimento' };
const IGNORE_LANGS = new Set(['ShaderLab', 'HLSL', 'GLSL', 'Mathematica', 'Wolfram Language', 'Makefile', 'CMake']);
const ENGINES = [['unity', 'Unity'], ['godot', 'Godot'], ['construct', 'Construct']];

async function api(path) {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'readme-updater' };
  if (TOKEN) headers.Authorization = `Bearer ${TOKEN}`;
  const res = await fetch(`https://api.github.com${path}`, { headers });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} em ${path}`);
  return res.json();
}

function areaPorTopics(topics) {
  for (const a of ['ciberseguranca', 'desenvolvimento', 'games']) if (topics.includes(a)) return a;
  return ENGINES.some(([t]) => topics.includes(t)) ? 'games' : 'desenvolvimento';
}

function techLabel(r) {
  const topics = r.topics || [];
  const engine = (ENGINES.find(([t]) => topics.includes(t)) || [])[1] || null;
  let lang = r.language;
  if (!lang || IGNORE_LANGS.has(lang)) lang = engine === 'Unity' ? 'C#' : null;
  return [engine, lang].filter(Boolean).join(' · ') || '—';
}

async function coletar() {
  const catalogo = JSON.parse(fs.readFileSync(CATALOGO, 'utf8')).projetos;
  const itens = new Map(catalogo.map(p => [p.repo.toLowerCase(), { ...p, url: null }]));
  const publicos = await api(`/users/${USER}/repos?per_page=100&type=owner&sort=pushed`);
  const hubs = new Set(Object.values(HUBS).map(h => h.toLowerCase()));
  for (const r of publicos) {
    const k = r.name.toLowerCase();
    if (r.fork || r.archived || k === USER.toLowerCase() || hubs.has(k)) continue;
    let item = itens.get(k);
    if (!item) { // repo público novo: entra sozinho
      item = { repo: r.name, nome: r.name.replace(/[_-]+/g, ' '), area: areaPorTopics(r.topics || []),
        tech: techLabel(r), descricao: r.description || '—' };
      itens.set(k, item);
    }
    item.privado = false;
    item.url = r.html_url;
  }
  return [...itens.values()];
}

const limpar = (t, lim = 95) => {
  t = String(t || '').replace(/\|/g, '/').replace(/\n/g, ' ').trim() || '—';
  return t.length <= lim ? t : t.slice(0, lim - 1).trimEnd() + '…';
};

function tabela(itens) {
  const linhas = ['| Projeto | Sobre | Tecnologia | Acesso |', '| --- | --- | :---: | :---: |'];
  for (const p of itens) {
    const pub = !p.privado && p.url;
    const nome = pub ? `[**${p.nome}**](${p.url})` : `**${p.nome}**`;
    linhas.push(`| ${nome} | ${limpar(p.descricao)} | \`${p.tech}\` | ${pub ? '🌐 público' : '🔒 privado'} |`);
  }
  return linhas.join('\n');
}

function renderArea(itens, area) {
  const doTipo = itens.filter(p => p.area === area); // ordem do catálogo; novos no fim
  if (doTipo.length) return tabela(doTipo);
  const hub = HUBS[area];
  const link = hub ? ` Acompanhe em [**${hub}**](https://github.com/${USER}/${hub}).` : '';
  return `> 🚧 Área em construção: os primeiros projetos estão a caminho.${link}`;
}

function renderLangs(itens) {
  const cont = new Map();
  for (const p of itens) {
    if (p.tech === '—') continue;
    const base = p.tech.split(' · ').pop();
    if (['Unity', 'Godot', 'Construct'].includes(base)) continue;
    cont.set(base, (cont.get(base) || 0) + 1);
  }
  if (!cont.size) return '_As linguagens aparecerão aqui assim que houver repositórios com código._';
  const top = [...cont].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const maior = top[0][1];
  return ['| Linguagem | Projetos | |', '| --- | :---: | --- |',
    ...top.map(([l, n]) => `| **${l}** | ${n} | \`${'█'.repeat(Math.max(1, Math.round(n / maior * 14)))}\` |`)].join('\n');
}

function trocarBloco(texto, nome, conteudo) {
  const re = new RegExp(`(<!--${nome}:START-->)([^]*?)(<!--${nome}:END-->)`);
  if (!re.test(texto)) throw new Error(`Marcadores ${nome}:START/END não encontrados no README.`);
  return texto.replace(re, (_, a, __, b) => `${a}\n${conteudo}\n${b}`);
}

(async () => {
  let itens;
  try { itens = await coletar(); }
  catch (e) { console.error('Falha ao buscar repositórios:', e.message); process.exit(1); } // não mexe no README
  const original = fs.readFileSync(README, 'utf8');
  let novo = original;
  novo = trocarBloco(novo, 'GAMES', renderArea(itens, 'games'));
  novo = trocarBloco(novo, 'CYBER', renderArea(itens, 'ciberseguranca'));
  novo = trocarBloco(novo, 'DEV', renderArea(itens, 'desenvolvimento'));
  novo = trocarBloco(novo, 'LANGS', renderLangs(itens));
  const jogos = itens.filter(p => p.area === 'games').length;
  novo = trocarBloco(novo, 'TOTAL', `**${itens.length}** projetos · **${jogos}** jogos`);
  if (novo !== original) { fs.writeFileSync(README, novo); console.log('README atualizado.'); }
  else console.log('Nada para atualizar.');
})();
