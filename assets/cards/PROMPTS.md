# Prompts pra gerar as auras (level-01-aura.png ... level-10-aura.png)

Efeito de energia/brilho saindo de trás da carta — maior que o card, pra
estourar pras bordas quando desenhado atrás dele. A cor segue a mesma
progressão das molduras (prata → azul → teal → roxo → dourado), mas o que
mais importa é a **forma/complexidade visual escalar de verdade** a cada
nível — não é só a mesma auréola redonda ficando mais brilhante ou mais
saturada. Nível 1 é quase nada (uma neblina fraca). Nível 10 tem que
parecer um efeito de carta lendária de verdade: labaredas/relâmpagos/
fragmentos de cristal/partículas voando, camadas de energia, algo
dramático — não um círculo de luz maior. O código anima isso depois
(pulsar opacidade/escala) — a imagem em si não precisa ser animada, só
precisa ficar cada vez mais elaborada/insana conforme o nível sobe.

Regras comuns:

- **Formato**: quadrado ou levemente vertical, bem maior que a carta em si
  (ex: 1400x1600px) — a carta vai ficar centralizada por cima, então a
  aura precisa sobrar bastante em volta pra "vazar" das bordas.
- **Fundo transparente de verdade** (alpha real, PNG) em tudo — sem
  preto, sem branco de fundo, só o efeito de energia e nada mais.
- **Sem carta, sem escudo, sem texto, sem moldura desenhada nela** — só o
  glow/energia em si, centralizado, pra eu sobrepor atrás do card
  separadamente.
- Estilo: mesmo universo visual das molduras (EA Sports FC / FIFA Ultimate
  Team), efeito de aura tipo carta lendária/especial.

## Nível 1 — quase nada (prata `#A9B6B4`)

```
Extremely faint silver-gray soft haze on a fully transparent background,
no card, no shield, no text — just the barest hint of a soft-edged light
bloom, almost invisible, no shape/detail to it at all. Square-ish canvas,
much larger than a trading card, centered, fading out toward the edges.
EA Sports FC / FIFA Ultimate Team aura effect style, entry-level/plain.
```

## Nível 2 — névoa leve (azul `#B9D6E8`)

```
Light steel-blue (#B9D6E8) soft mist/haze on a transparent background,
a bit more visible than level 1 but still just a plain soft glow with no
rays or particles yet. Transparent background, no card, no shield, no
text. Square-ish canvas, centered, larger than a trading card, fading
toward the edges.
```

## Nível 3 — raios de luz aparecem (`#44D9D0`)

```
Teal/cyan (#44D9D0) radial glow on a transparent background — this is
where actual light RAYS start appearing, radiating outward from a
brighter core, still fairly calm and thin. No card, no shield, no text.
Square-ish canvas, larger than a trading card, glow centered, fading
toward the edges.
```

## Nível 4 — raios + faíscas (`#44D9D0`)

```
Teal/cyan (#44D9D0) energy glow, clearly more elaborate than level 3 —
thicker, more numerous light rays, plus small floating spark/particle
details drifting near the core. Transparent background, no card, no
shield, no text. Square-ish canvas, larger than a card, glow centered,
fading toward the edges.
```

## Nível 5 — cristais quebrando (`#B786FF`)

```
Purple/violet (#B786FF) energy glow on a transparent background — a real
jump in complexity from the teal tier: jagged crystal shard fragments
floating around a bright core, sharp angular light flares, more visual
texture overall, not just a round glow anymore. No card, no shield, no
text. Square-ish canvas, larger than a trading card, centered, fading
toward the edges.
```

## Nível 6 — cristais + energia girando (`#B786FF`)

```
Purple/violet (#B786FF) energy effect, more elaborate than level 5 —
more crystal shards, plus visible swirling/spiraling energy wisps curling
around the core, layered depth (some shards closer, some farther,
overlapping). Transparent background, no card, no shield, no text.
Square-ish canvas, larger than a card, centered, fading toward the edges.
```

## Nível 7 — tempestade de cristal (`#B786FF`)

```
Purple/violet (#B786FF) effect, the most dramatic and busy version of
this tier — a small storm of crystal shards and swirling energy wisps
around an intense bright core, sharp light flares shooting outward,
noticeably more chaotic/energetic than level 6. Transparent background,
no card, no shield, no text. Square-ish canvas, larger than a trading
card, centered, fading toward the edges.
```

## Nível 8 — chamas começam (`#FFD166`)

```
Warm gold/amber (#FFD166) effect on a transparent background — a real
style shift from the purple tier: actual flickering flame-like tendrils
curling upward/outward from a radiant core, mixed with light rays,
legendary-card feel. No card, no shield, no text. Square-ish canvas,
larger than a trading card, centered, fading toward the edges.
```

## Nível 9 — labaredas + brasas (`#FFD166`)

```
Warm gold/amber (#FFD166) effect, more elaborate than level 8 — larger,
more numerous flame tendrils, glowing ember/spark particles floating
around them, brighter and richer core. Transparent background, no card,
no shield, no text. Square-ish canvas, larger than a trading card,
centered, fading toward the edges.
```

## Nível 10 — inferno dourado, o mais insano de todos

```
Warm gold/amber (#FFD166) effect, the most dramatic and elaborate version
of the entire set — a small inferno of flame tendrils, drifting ember
particles, and sharp radiant light flares all layered together around an
intensely bright core, clearly more chaotic/busy than level 9, real
"ultimate/icon card" spectacle feel. Transparent background, no card, no
shield, no text. Square-ish canvas, larger than a trading card, glow
centered, fading toward the edges.
```

---

## Depois de gerar

1. Exportar como **PNG com canal alpha real**, sem fundo preto/branco:
   `level-01-aura.png` ... `level-10-aura.png`.
2. Colocar na pasta `input/` e avisar — eu:
   - Confiro alpha real.
   - Converto pra `.webp`.
   - Copio pra `assets/cards/`.
   - Escrevo o código pra desenhar atrás da carta (`zIndex` negativo /
     antes do frame) com animação de pulsar (opacidade e escala) via CSS,
     mais forte quanto maior o nível.
