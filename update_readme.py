#!/usr/bin/env python3
"""Atualiza as seções automáticas do README com os repositórios públicos do perfil."""
import json
import os
import re
import sys
import urllib.request
from collections import Counter
from datetime import datetime

USER = os.environ.get("GH_USER", "Tacioli21")
TOKEN = os.environ.get("GITHUB_TOKEN")
README = os.environ.get("README_PATH", "README.md")
MAX_REPOS = 6
MAX_LANGS = 6
# Linguagens auxiliares que o GitHub às vezes detecta como principal em projetos de engine
IGNORE_LANGS = {"ShaderLab", "HLSL", "GLSL", "Makefile"}


def fetch_repos():
    url = f"https://api.github.com/users/{USER}/repos?per_page=100&type=owner&sort=pushed"
    headers = {"Accept": "application/vnd.github+json", "User-Agent": "readme-updater"}
    if TOKEN:
        headers["Authorization"] = f"Bearer {TOKEN}"
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=30) as resp:
        repos = json.load(resp)
    repos = [
        r for r in repos
        if not r["fork"]
        and not r["archived"]
        and r["name"].lower() != USER.lower()  # ignora o próprio repositório do perfil
    ]
    repos.sort(key=lambda r: r["pushed_at"], reverse=True)
    return repos


def clean(text, limit=110):
    text = (text or "").replace("|", "/").replace("\n", " ").strip()
    if not text:
        return "—"
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def render_repos(repos):
    if not repos:
        return "_Os projetos aparecerão aqui assim que forem publicados._"
    lines = [
        "| Projeto | Descrição | Tecnologia | ⭐ | Atualizado |",
        "| --- | --- | --- | :---: | :---: |",
    ]
    for r in repos[:MAX_REPOS]:
        date = datetime.strptime(r["pushed_at"], "%Y-%m-%dT%H:%M:%SZ").strftime("%d/%m/%Y")
        lines.append(
            f"| [**{r['name']}**]({r['html_url']}) "
            f"| {clean(r['description'])} "
            f"| {r['language'] or '—'} "
            f"| {r['stargazers_count']} "
            f"| {date} |"
        )
    return "\n".join(lines)


def render_langs(repos):
    counts = Counter(
        r["language"] for r in repos if r["language"] and r["language"] not in IGNORE_LANGS
    )
    if not counts:
        return "_As linguagens aparecerão aqui assim que houver repositórios com código._"
    top = counts.most_common(MAX_LANGS)
    biggest = top[0][1]
    lines = ["| Linguagem | Repositórios | |", "| --- | :---: | --- |"]
    for lang, n in top:
        bar = "█" * max(1, round(n / biggest * 12))
        lines.append(f"| **{lang}** | {n} | `{bar}` |")
    return "\n".join(lines)


def replace_block(text, name, content):
    pattern = re.compile(rf"(<!--{name}:START-->)(.*?)(<!--{name}:END-->)", re.S)
    if not pattern.search(text):
        raise SystemExit(f"Marcadores {name}:START/END não encontrados no README.")
    return pattern.sub(lambda m: f"{m.group(1)}\n{content}\n{m.group(3)}", text)


def main():
    try:
        repos = fetch_repos()
    except Exception as exc:  # não mexe no README se a API falhar
        print(f"Falha ao buscar repositórios: {exc}", file=sys.stderr)
        sys.exit(1)

    with open(README, encoding="utf-8") as f:
        original = f.read()

    updated = replace_block(original, "REPOS", render_repos(repos))
    updated = replace_block(updated, "LANGS", render_langs(repos))

    if updated != original:
        with open(README, "w", encoding="utf-8") as f:
            f.write(updated)
        print("README atualizado.")
    else:
        print("Nada para atualizar.")


if __name__ == "__main__":
    main()
