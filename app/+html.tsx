import { ScrollViewStyleReset } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

export default function Root({ children }: PropsWithChildren) {
  return (
    <html lang="pt-BR">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no, viewport-fit=cover" />
        <meta name="description" content="Pelada Manager — gestão de peladas, lista, sorteio de times e placar ao vivo." />

        {/* O convite deste app viaja como link colado em grupo de WhatsApp. Sem estas
            tags ele chega como uma linha azul sem imagem nem explicação — indistinguível
            de link suspeito, num lugar onde as pessoas foram ensinadas a não clicar.
            A URL da imagem precisa ser ABSOLUTA: o WhatsApp e o Facebook buscam a
            imagem do servidor deles, e caminho relativo não resolve de lá.
            O cartão sai de `node scripts/gerar-og-image.mjs`. */}
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content="Pelada Manager" />
        <meta property="og:locale" content="pt_BR" />
        <meta property="og:title" content="Pelada Manager — sua pelada organizada antes da bola rolar" />
        <meta property="og:description" content="Lista de confirmados, sorteio de times equilibrado, caixinha do grupo e placar ao vivo. Grátis para começar." />
        <meta property="og:url" content="https://exemplo.com/" />
        <meta property="og:image" content="https://exemplo.com/og.png" />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta property="og:image:alt" content="Pelada Manager — lista de confirmados, times, financeiro e estatísticas." />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content="Pelada Manager — sua pelada organizada antes da bola rolar" />
        <meta name="twitter:description" content="Lista de confirmados, sorteio de times equilibrado, caixinha do grupo e placar ao vivo." />
        <meta name="twitter:image" content="https://exemplo.com/og.png" />

        {/* PWA manifest */}
        <link rel="manifest" href="/manifest.json" />
        <meta name="theme-color" content="#06111F" />

        {/* iOS "Add to Home Screen" support */}
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="Pelada Manager" />
        <link rel="apple-touch-icon" href="/logo192.png" />

        <ScrollViewStyleReset />
        <style>{`
          html, body, #root {
            width: 100%;
            min-height: 100%;
            max-width: 100%;
            overflow-x: hidden;
            background: #06111F;
          }
          *, *::before, *::after { box-sizing: border-box; }
        `}</style>
      </head>
      <body>{children}</body>
    </html>
  );
}
