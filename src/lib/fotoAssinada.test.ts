import { ehCaminhoDeFoto, limparCacheDeFotos, assinarFotos, assinarFotosDasLinhas } from './fotoAssinada';

const mockCreateSignedUrls = jest.fn();

jest.mock('@/src/lib/supabase', () => ({
  supabase: { storage: { from: () => ({ createSignedUrls: (...args: unknown[]) => mockCreateSignedUrls(...args) }) } },
}));

beforeEach(() => {
  limparCacheDeFotos();
  mockCreateSignedUrls.mockReset();
});

describe('ehCaminhoDeFoto', () => {
  it('reconhece caminho do bucket', () => {
    expect(ehCaminhoDeFoto('abc/avatar.jpg')).toBe(true);
  });

  it('não mexe em URL pronta nem em vazio', () => {
    expect(ehCaminhoDeFoto('https://exemplo/foto.jpg')).toBe(false);
    expect(ehCaminhoDeFoto(null)).toBe(false);
  });
});

describe('assinarFotos', () => {
  it('assina uma vez e reaproveita do cache', async () => {
    mockCreateSignedUrls.mockResolvedValue({ data: [{ path: 'u1/avatar.jpg', signedUrl: 'https://assinada/1' }], error: null });

    const primeira = await assinarFotos(['u1/avatar.jpg']);
    expect(primeira.get('u1/avatar.jpg')).toBe('https://assinada/1');

    const segunda = await assinarFotos(['u1/avatar.jpg']);
    expect(segunda.get('u1/avatar.jpg')).toBe('https://assinada/1');
    expect(mockCreateSignedUrls).toHaveBeenCalledTimes(1);
  });

  it('pede um lote só, sem repetir caminho', async () => {
    mockCreateSignedUrls.mockResolvedValue({ data: [], error: null });
    await assinarFotos(['u1/avatar.jpg', 'u1/avatar.jpg', 'u2/avatar.jpg', null, 'https://ja/pronta.jpg']);
    expect(mockCreateSignedUrls).toHaveBeenCalledWith(['u1/avatar.jpg', 'u2/avatar.jpg'], expect.any(Number));
  });

  it('não quebra quando a API falha', async () => {
    mockCreateSignedUrls.mockRejectedValue(new Error('offline'));
    await expect(assinarFotos(['u1/avatar.jpg'])).resolves.toEqual(new Map());
  });
});

describe('assinarFotosDasLinhas', () => {
  it('troca caminho por URL e zera o que não pôde ser assinado', async () => {
    mockCreateSignedUrls.mockResolvedValue({
      data: [
        { path: 'u1/avatar.jpg', signedUrl: 'https://assinada/avatar' },
        { path: 'u1/carta.webp', signedUrl: null, error: 'not found' },
      ],
      error: null,
    });

    const linhas = [{ id: 'u1', foto_url: 'u1/avatar.jpg', foto_carta_url: 'u1/carta.webp' }];
    await assinarFotosDasLinhas(linhas as unknown as Record<string, unknown>[]);

    expect(linhas[0].foto_url).toBe('https://assinada/avatar');
    expect(linhas[0].foto_carta_url).toBeNull();
  });

  it('deixa URL antiga intacta', async () => {
    mockCreateSignedUrls.mockResolvedValue({ data: [], error: null });
    const linhas = [{ id: 'u1', foto_url: 'https://legado/foto.jpg', foto_carta_url: null }];
    await assinarFotosDasLinhas(linhas as unknown as Record<string, unknown>[]);
    expect(linhas[0].foto_url).toBe('https://legado/foto.jpg');
  });
});
