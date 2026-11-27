#!/usr/bin/env python3
"""
scripts/mark-highlights.py

Markiert Textstellen in einer Interview-Seite dauerhaft mit
<mark class="hl"> (schwarz hinterlegt, siehe style.css; Klick blendet den
übrigen Text aus, siehe main.js). Das letzte Stück jeder Stelle bekommt
zusätzlich die Klasse hl-end.

Die Stellen stehen in einer Textdatei, eine Stelle pro Zeile. Kleine
Abweichungen bei Anführungszeichen, Apostrophen, Gedankenstrichen und
Leerzeichen werden ausgeglichen; Links innerhalb einer Stelle bleiben
erhalten. Gesucht wird nur im automatisch erzeugten Gesprächsteil.

Aufruf:
  python3 scripts/mark-highlights.py <seite.html> <stellen.txt> [--dry]
  --dry  nur prüfen, welche Stellen gefunden werden, nichts schreiben
"""
import html
import re
import sys

MAP = {'’': "'", '‘': "'", '“': '"', '”': '"', '–': '-', '—': '-'}


def nchar(c):
    return MAP.get(c, c)


def mark_in_para(ph_html, phrase):
    toks = re.split(r'(<[^>]+>|&[a-zA-Z#0-9]+;)', ph_html)
    chars = []
    for ti, t in enumerate(toks):
        if not t or t.startswith('<'):
            continue
        if t.startswith('&'):
            chars.append((nchar(html.unescape(t)), ti, -1))
            continue
        for ci, c in enumerate(t):
            c = ' ' if c.isspace() else c
            if c == ' ' and chars and chars[-1][0] == ' ':
                continue  # Mehrfach-Leerzeichen
            chars.append((nchar(c), ti, ci))
    text = ''.join(c[0] for c in chars)
    target = re.sub(r'\s+', ' ', ''.join(nchar(c) for c in phrase)).rstrip('.').rstrip()
    k = text.find(target)
    if k < 0:
        return None
    a, b = k, k + len(target)
    while b < len(text) and text[b] in '.?!"\'':
        b += 1
    rng = {}
    for idx in range(a, b):
        _, ti, ci = chars[idx]
        rng.setdefault(ti, []).append(ci)
    last = max(rng)
    out = []
    for ti, t in enumerate(toks):
        if ti in rng:
            cls = 'hl hl-end' if ti == last else 'hl'
            cis = rng[ti]
            if cis == [-1]:
                out.append('<mark class="%s">' % cls + t + '</mark>')
                continue
            lo, hi = min(cis), max(cis) + 1
            out.append(t[:lo] + '<mark class="%s">' % cls + t[lo:hi] + '</mark>' + t[hi:])
        else:
            out.append(t)
    return ''.join(out)


def main():
    page, phfile = sys.argv[1], sys.argv[2]
    dry = '--dry' in sys.argv
    phrases = [l.strip() for l in open(phfile, encoding='utf8').read().split('\n') if l.strip()]
    s = open(page, encoding='utf8').read()
    st = s.index('<!-- AUTO-GENERATED TURNS START')
    head, body = s[:st], s[st:]
    missing = []
    done = 0
    for phrase in phrases:
        for m in re.finditer(r'<p>(.*?)</p>', body, re.S):
            r = mark_in_para(m.group(1), phrase)
            if r is not None:
                body = body[:m.start(1)] + r + body[m.end(1):]
                done += 1
                break
        else:
            missing.append(phrase)
    print(done, 'gefunden von', len(phrases))
    for x in missing:
        print('FEHLT:', x[:100])
    if not dry:
        open(page, 'w', encoding='utf8').write(head + body)


if __name__ == '__main__':
    main()
