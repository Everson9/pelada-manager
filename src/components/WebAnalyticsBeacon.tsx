import { useEffect } from 'react';
import { Platform } from 'react-native';

import { CF_BEACON_CONFIG, podeMedir } from '@/src/lib/webAnalytics';
import { useAuth } from '@/src/state/AuthContext';

// Medição de audiência do Cloudflare Web Analytics.
//
// Por que isto é um componente e não uma linha em `app/+html.tsx`: aquele arquivo
// é o esqueleto de TODAS as rotas web, e a política de privacidade promete o
// contrário — "nas páginas públicas do site (a página inicial, a política de
// privacidade e os termos)... dentro do app, com você logado, não há medição de
// audiência de terceiro". Beacon global mede a pelada inteira e transforma a
// política em promessa falsa.
export function WebAnalyticsBeacon() {
  // A política tem duas frases, e a segunda é a mais estreita: mede-se a página
  // inicial, a política e os termos, e "dentro do app, com você logado, não há
  // medição de audiência de terceiro". Política e termos abrem PELO app, com
  // sessão viva — então visitante define quem é medido, não a rota. Sem sessão,
  // as três páginas são site; com sessão, as mesmas três são app.
  const { session, loaded } = useAuth();

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || typeof document === 'undefined') return;
    if (!loaded || session) return;
    const jaInjetado = Boolean(document.querySelector('script[data-cf-beacon]'));
    if (!podeMedir(window.location.search, jaInjetado)) return;

    const script = document.createElement('script');
    script.type = 'module';
    script.defer = true;
    script.src = 'https://static.cloudflareinsights.com/beacon.min.js';
    script.setAttribute('data-cf-beacon', JSON.stringify(CF_BEACON_CONFIG));
    document.head.appendChild(script);
  }, [loaded, session]);

  return null;
}
