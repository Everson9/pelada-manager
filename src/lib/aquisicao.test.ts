import { capturarOrigem, classificarOrigem, lerOrigemCapturada } from './aquisicao';

function entrada(url: string, referrer = '') {
  const parsed = new URL(url);
  return { params: parsed.searchParams, pathname: parsed.pathname, referrer };
}

describe('classificarOrigem', () => {
  it('campanha vence tudo, e guarda a fonte', () => {
    expect(classificarOrigem(entrada('https://exemplo.com/?utm_source=insta'))).toEqual({
      origem: 'campanha',
      detalhe: 'insta',
    });
  });

  it('`?convite=` é convite, e guarda o código da pelada que trouxe a conta', () => {
    expect(classificarOrigem(entrada('https://exemplo.com/?convite=kp7xq2'))).toEqual({
      origem: 'convite',
      detalhe: 'KP7XQ2',
    });
  });

  it('campanha ainda vence o convite quando as duas coisas estão na URL', () => {
    // O organizador pode impulsionar o próprio link de convite num anúncio. Se ele
    // escreveu o `utm_source`, é a campanha que ele quer medir.
    expect(classificarOrigem(entrada('https://exemplo.com/?utm_source=meta&convite=KP7XQ2')).origem).toBe(
      'campanha'
    );
  });

  it('URL com `?code=` continua NÃO sendo convite', () => {
    // `code` é o parâmetro do retorno do login com Google (PKCE). O link de convite
    // tem nome próprio justamente para não disputar este.
    expect(classificarOrigem(entrada('https://exemplo.com/?code=KP7XQ2')).origem).toBe('direto');
  });

  it('`?convite=` com lixo não inventa um convite', () => {
    expect(classificarOrigem(entrada('https://exemplo.com/?convite=abc')).origem).toBe('direto');
    expect(classificarOrigem(entrada('https://exemplo.com/?convite=')).origem).toBe('direto');
  });

  it('o code do login com Google não vira canal de aquisição', () => {
    const pkce = 'https://exemplo.com/?code=8f1c4a2e-9b77-4b3a-9d0e-5c2f1a6b7d84';
    expect(classificarOrigem(entrada(pkce)).origem).toBe('direto');
  });

  it('abrir a tela de convite NÃO é chegar por convite', () => {
    // `/invite` é a tela do organizador: quem a abre já está dentro da pelada.
    expect(classificarOrigem(entrada('https://exemplo.com/invite')).origem).toBe('direto');
  });

  it('vindo de fora sem campanha é indicação, e guarda quem indicou', () => {
    expect(classificarOrigem(entrada('https://exemplo.com/', 'https://www.google.com/search'))).toEqual({
      origem: 'indicacao',
      detalhe: 'www.google.com',
    });
  });

  it('o próprio site não indica ninguém a si mesmo', () => {
    expect(
      classificarOrigem(entrada('https://exemplo.com/', 'https://exemplo.com/ranking')).origem
    ).toBe('direto');
  });

  it('sem nada é direto', () => {
    expect(classificarOrigem(entrada('https://exemplo.com/'))).toEqual({ origem: 'direto', detalhe: null });
  });

  it('referrer quebrado não derruba a classificação', () => {
    expect(classificarOrigem(entrada('https://exemplo.com/', 'nao-e-url')).origem).toBe('direto');
  });
});

describe('etiqueta guardada no navegador', () => {
  const V1 = 'pelada-manager:origem:v1';
  const V2 = 'pelada-manager:origem:v2';

  // O ambiente de teste roda em node, sem `window` nem `localStorage`. O modulo so
  // pede os dois metodos que usa, entao um armazem de memoria basta — e mantem o
  // teste falando de comportamento, nao de navegador.
  const armazem = new Map<string, string>();
  beforeAll(() => {
    (globalThis as unknown as { window: unknown }).window = { location: { search: '', pathname: '/' } };
    (globalThis as unknown as { document: unknown }).document = { referrer: '' };
    (globalThis as unknown as { localStorage: unknown }).localStorage = {
      getItem: (k: string) => armazem.get(k) ?? null,
      setItem: (k: string, v: string) => void armazem.set(k, v),
      removeItem: (k: string) => void armazem.delete(k),
      clear: () => armazem.clear(),
    };
  });

  beforeEach(() => {
    armazem.clear();
  });

  it('convite guardado na v1 nao atravessa a migracao', () => {
    // Organizador que abriu "Convidar jogadores" antes da correcao tem `convite`
    // salvo na v1. Sem a troca de chave, ele mandaria esse rotulo no proximo login.
    // Segue valendo depois de 02/09: a v2 voltou a ACEITAR `convite`, mas a v1
    // etiquetava a tela do proprio organizador, e isso nunca foi uma chegada.
    localStorage.setItem(V1, JSON.stringify({ origem: 'convite', detalhe: null }));
    capturarOrigem();
    expect(localStorage.getItem(V1)).toBeNull();
    expect(lerOrigemCapturada()?.origem).not.toBe('convite');
  });

  it('campanha guardada na v1 SOBREVIVE a migracao', () => {
    // Quem chegou por anuncio e ainda nao criou conta nao pode perder a campanha:
    // esse dado nao volta, e e o motivo de o rastreio existir.
    localStorage.setItem(V1, JSON.stringify({ origem: 'campanha', detalhe: 'insta' }));
    capturarOrigem();
    expect(localStorage.getItem(V1)).toBeNull();
    expect(lerOrigemCapturada()).toEqual({ origem: 'campanha', detalhe: 'insta' });
  });

  it('indicacao guardada na v1 tambem sobrevive', () => {
    localStorage.setItem(V1, JSON.stringify({ origem: 'indicacao', detalhe: 'www.google.com' }));
    capturarOrigem();
    expect(lerOrigemCapturada()).toEqual({ origem: 'indicacao', detalhe: 'www.google.com' });
  });

  it('convite guardado na v2 e aceito na leitura, agora que o link existe', () => {
    // Inverteu de proposito em 02/09: enquanto o app nao emitia link, este rotulo
    // media um canal inexistente e a leitura o descartava. Com `?convite=CODIGO`
    // emitido por `app/invite.tsx`, ele voltou a significar alguma coisa.
    localStorage.setItem(V2, JSON.stringify({ origem: 'convite', detalhe: 'KP7XQ2' }));
    expect(lerOrigemCapturada()).toEqual({ origem: 'convite', detalhe: 'KP7XQ2' });
  });

  it('campanha guardada continua valendo', () => {
    localStorage.setItem(V2, JSON.stringify({ origem: 'campanha', detalhe: 'insta' }));
    expect(lerOrigemCapturada()).toEqual({ origem: 'campanha', detalhe: 'insta' });
  });
});
