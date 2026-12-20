# Prompt pro botão de abrir a navbar rápida (quicknav-handle.png)

Ícone/botão único, redondo, que fica meio-grudado na borda esquerda da
tela (só metade aparece, o resto "sai" pra fora da tela) — ao tocar, abre
o leque de atalhos. É só ESSE botão que precisa de imagem nova; os 6
ícones do leque (bola, mercado, financeiro, relógio, megafone, troféu)
já estão bons.

```
Circular app icon button, glossy game-HUD style, dark navy background
(#06111F) with a bright neon lime-green (#C8FF3D) accent — same palette as
an EA Sports FC / FIFA Ultimate Team interface. Small football/soccer ball
motif or a simple ">" chevron/arrow at the center suggesting "open/expand",
subtle glow/rim light around the edge, slight 3D bevel, premium mobile-app
button feel. Square canvas with transparent background (true alpha, PNG),
the circle centered and filling most of the frame. No text, no logos.
```

## Depois de gerar

Exportar como PNG com alpha real, nomear `quicknav-handle.png`, colocar em
`input/` e avisar — eu converto pra webp e troco o ícone genérico
("apps" cinza) pelo botão de verdade em `src/components/QuickNavFab.tsx`.
