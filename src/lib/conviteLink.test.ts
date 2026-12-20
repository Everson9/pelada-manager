import {
  baseDoLink,
  capturarConviteDaUrl,
  guardarConvitePendente,
  lerCodigoDaBusca,
  lerConvitePendente,
  limparConvitePendente,
  limparParamDaUrl,
  montarLinkDeConvite,
  normalizarCodigo,
} from './conviteLink';

describe('lendo o código da URL', () => {
  it('aceita o parâmetro próprio e normaliza para maiúsculas', () => {
    expect(lerCodigoDaBusca('?convite=kp7xq2')).toBe('KP7XQ2');
  });

  it('IGNORA `?code=`, que é do retorno do login com Google', () => {
    // Este é o defeito que a separação de parâmetros existe para impedir: o
    // `code` do PKCE não pode ser lido como convite, ou todo login social vira
    // uma tentativa de entrar numa pelada inexistente.
    expect(lerCodigoDaBusca('?code=KP7XQ2')).toBeNull();
    expect(lerCodigoDaBusca('?code=8f1c4a2e-9b77-4b3a-9d0e-5c2f1a6b7d84')).toBeNull();
  });

  it('recusa lixo antes de gastar tentativa do limitador', () => {
    // `join_pelada_by_code` conta tentativa com código inválido e trava em 10
    // por 10 minutos. Link truncado ou colado errado não pode consumir isso.
    expect(lerCodigoDaBusca('?convite=')).toBeNull();
    expect(lerCodigoDaBusca('?convite=abc')).toBeNull();
    expect(lerCodigoDaBusca('?convite=KP7XQ2-EXTRA-LONGO-DEMAIS')).toBeNull();
    expect(lerCodigoDaBusca('?convite=<script>')).toBeNull();
    expect(lerCodigoDaBusca('?utm_source=meta')).toBeNull();
    expect(lerCodigoDaBusca('')).toBeNull();
  });

  it('aceita códigos legados fora do formato de 6 do gerador atual', () => {
    // Peladas antigas e as de teste têm código com outro tamanho. O link tem que
    // funcionar para elas — validar contra o gerador de hoje as deixaria de fora.
    expect(normalizarCodigo('TESTEFREE')).toBe('TESTEFREE');
    expect(normalizarCodigo('TESTE1')).toBe('TESTE1');
  });

  it('convive com outros parâmetros na mesma URL', () => {
    expect(lerCodigoDaBusca('?utm_source=meta&convite=KP7XQ2')).toBe('KP7XQ2');
  });
});

describe('montando o link', () => {
  it('usa o parâmetro próprio, nunca `code`', () => {
    expect(montarLinkDeConvite('KP7XQ2', 'https://exemplo.com')).toBe(
      'https://exemplo.com/?convite=KP7XQ2'
    );
  });

  it('não duplica a barra quando a base já termina com uma', () => {
    expect(montarLinkDeConvite('KP7XQ2', 'https://exemplo.com/')).toBe(
      'https://exemplo.com/?convite=KP7XQ2'
    );
  });

  it('o que ele monta é o que a leitura entende — ida e volta', () => {
    const link = montarLinkDeConvite('KP7XQ2', 'https://exemplo.com');
    expect(lerCodigoDaBusca(new URL(link).search)).toBe('KP7XQ2');
  });

  it('fora do navegador cai no endereço público, e não em localhost', () => {
    // No APK não existe `window`. Um link com o endereço de dentro do aparelho
    // não abriria na mão de ninguém.
    expect(baseDoLink(false)).toBe('https://exemplo.com');
  });
});

describe('o convite pendente atravessa o login', () => {
  const armazem = new Map<string, string>();

  beforeAll(() => {
    (globalThis as unknown as { localStorage: unknown }).localStorage = {
      getItem: (k: string) => armazem.get(k) ?? null,
      setItem: (k: string, v: string) => void armazem.set(k, v),
      removeItem: (k: string) => void armazem.delete(k),
      clear: () => armazem.clear(),
    };
  });

  beforeEach(() => armazem.clear());

  it('guarda e devolve o código', () => {
    guardarConvitePendente('KP7XQ2');
    expect(lerConvitePendente()).toBe('KP7XQ2');
  });

  it('o ÚLTIMO link vence, ao contrário da etiqueta de origem', () => {
    // Origem responde "por onde a conta entrou" e só acontece uma vez; convite é
    // uma ação, e quem clicou em dois links quer o que está na tela agora.
    guardarConvitePendente('KP7XQ2');
    guardarConvitePendente('ZM4TDX');
    expect(lerConvitePendente()).toBe('ZM4TDX');
  });

  it('recusa devolver lixo que alguém tenha escrito na chave à mão', () => {
    localStorage.setItem('pelada-manager:convite-pendente', 'nao-e-codigo');
    expect(lerConvitePendente()).toBeNull();
    localStorage.setItem('pelada-manager:convite-pendente', '{"codigo":"nao-e-codigo"}');
    expect(lerConvitePendente()).toBeNull();
    localStorage.setItem('pelada-manager:convite-pendente', '{quebrado');
    expect(lerConvitePendente()).toBeNull();
  });

  it('o convite pertence a quem o viu primeiro, e some para a conta seguinte', () => {
    // localStorage é do NAVEGADOR, não da sessão. Sem dono, quem entrasse depois
    // no mesmo computador recebia o convite de outra pessoa — e podia aceitar,
    // entrando num grupo que nunca o chamou.
    guardarConvitePendente('KP7XQ2');
    expect(lerConvitePendente('user-a')).toBe('KP7XQ2');   // A viu primeiro: vira dono
    expect(lerConvitePendente('user-a')).toBe('KP7XQ2');   // e continua sendo dele
    expect(lerConvitePendente('user-b')).toBeNull();       // B não herda nada
    // E não sobra resto: depois de recusado a B, some para todo mundo.
    expect(lerConvitePendente('user-a')).toBeNull();
  });

  it('antes de existir conta o convite não tem dono, e espera o login', () => {
    // É o caso principal: a pessoa clica no link SEM conta, cria a conta, e é
    // nesse primeiro login que a pergunta tem que aparecer.
    guardarConvitePendente('KP7XQ2');
    expect(lerConvitePendente()).toBe('KP7XQ2');
    expect(lerConvitePendente(null)).toBe('KP7XQ2');
    expect(lerConvitePendente('user-a')).toBe('KP7XQ2');
  });

  it('link novo troca o dono: quem clicou agora é quem responde', () => {
    guardarConvitePendente('KP7XQ2');
    expect(lerConvitePendente('user-a')).toBe('KP7XQ2');
    guardarConvitePendente('ZM4TDX');
    expect(lerConvitePendente('user-b')).toBe('ZM4TDX');
  });

  it('convite gravado no formato antigo (código puro) ainda é aceito', () => {
    // Navegador que capturou o convite antes desta mudança tem o código cru na
    // chave. Descartá-lo perderia um convite legítimo em quem só recarregou.
    localStorage.setItem('pelada-manager:convite-pendente', 'KP7XQ2');
    expect(lerConvitePendente('user-a')).toBe('KP7XQ2');
    expect(lerConvitePendente('user-b')).toBeNull();
  });

  it('limpar apaga de verdade — convite recusado não pode voltar na próxima abertura', () => {
    guardarConvitePendente('KP7XQ2');
    limparConvitePendente();
    expect(lerConvitePendente()).toBeNull();
  });

  it('a captura lê a barra de endereço e guarda para depois do login', () => {
    (globalThis as unknown as { window: unknown }).window = { location: { search: '?convite=KP7XQ2' } };
    expect(capturarConviteDaUrl()).toBe('KP7XQ2');
    expect(lerConvitePendente()).toBe('KP7XQ2');
  });

  it('respondida a pergunta, o parâmetro sai da barra e não volta na recarga', () => {
    // Sem isto o convite ressuscita a cada recarga: a resposta apaga o código
    // guardado, mas a URL continua com o parâmetro e a abertura seguinte o
    // captura de novo — quem já entrou é perguntado outra vez.
    let href = 'https://exemplo.com/peladas?utm_source=meta&convite=KP7XQ2';
    const janela = {
      location: {
        get href() { return href; },
        get search() { return new URL(href).search; },
      },
      history: {
        state: null,
        replaceState: (_e: unknown, _t: string, url: string) => {
          href = new URL(url, 'https://exemplo.com').toString();
        },
      },
    };
    (globalThis as unknown as { window: unknown }).window = janela;

    expect(capturarConviteDaUrl()).toBe('KP7XQ2');
    limparConvitePendente();
    limparParamDaUrl();

    expect(href).toBe('https://exemplo.com/peladas?utm_source=meta');
    expect(capturarConviteDaUrl()).toBeNull();
    expect(lerConvitePendente()).toBeNull();
  });

  it('visita sem convite não apaga um convite já guardado', () => {
    // A pessoa clica no link, cai na landing, navega para o login: a segunda
    // abertura não tem o parâmetro, e não pode ser ela a perder o convite.
    guardarConvitePendente('KP7XQ2');
    (globalThis as unknown as { window: unknown }).window = { location: { search: '' } };
    expect(capturarConviteDaUrl()).toBeNull();
    expect(lerConvitePendente()).toBe('KP7XQ2');
  });
});
