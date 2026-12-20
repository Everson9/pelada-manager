/** Endereço público do produto na web.
 *
 *  Existe como constante porque o app instalado precisa dele: gateway de
 *  pagamento não aceita `peladascaffold://` como URL de retorno, então o
 *  callback do checkout aponta pra web mesmo quando quem assina está no APK
 *  (ver `startCheckout`). No navegador o certo continua sendo
 *  `window.location.origin` — em preview/local o domínio é outro. */
export const SITE_URL = 'https://exemplo.com';
