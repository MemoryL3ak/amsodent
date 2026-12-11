import { credImapPara, parsearCabeceras, parteDeTexto, textoPropio } from './campanas-imap';

describe('campanas-imap', () => {
  describe('credImapPara', () => {
    const env = { SMTP_USER: 'contacto@amsodentmedical.cl', SMTP_PASS: 'clave app' } as any;

    it('usa la clave SMTP solo para la casilla SMTP', () => {
      expect(credImapPara('Contacto@AmsodentMedical.cl', env)).toEqual({ host: 'imap.gmail.com', port: 993, user: 'contacto@amsodentmedical.cl', pass: 'clave app' });
      expect(credImapPara('otra@amsodentmedical.cl', env)).toBeNull();
    });

    it('sin clave o apagado no hay IMAP', () => {
      expect(credImapPara('contacto@amsodentmedical.cl', { SMTP_USER: 'contacto@amsodentmedical.cl' } as any)).toBeNull();
      expect(credImapPara('contacto@amsodentmedical.cl', { ...env, CAMPANAS_IMAP: 'off' })).toBeNull();
    });

    it('respeta IMAP_HOST / IMAP_PORT y deduce el host de un SMTP que no es Gmail', () => {
      expect(credImapPara('contacto@amsodentmedical.cl', { ...env, IMAP_HOST: 'mail.x.cl', IMAP_PORT: '143' })).toMatchObject({ host: 'mail.x.cl', port: 143 });
      expect(credImapPara('contacto@amsodentmedical.cl', { ...env, SMTP_HOST: 'smtp.x.cl' })).toMatchObject({ host: 'imap.x.cl', port: 993 });
    });
  });

  it('parsearCabeceras junta las líneas plegadas y pasa los nombres a minúsculas', () => {
    const c = parsearCabeceras('Auto-Submitted: auto-replied\r\nX-Autoreply:\r\n yes\r\nPrecedence: bulk\r\n\r\n');
    expect(c).toEqual({ 'auto-submitted': 'auto-replied', 'x-autoreply': 'yes', precedence: 'bulk' });
  });

  describe('textoPropio', () => {
    it('corta en la cita de Gmail', () => {
      const t = 'Hola, me interesa.\r\nSaludos\r\n\r\nEl mié, 10 dic 2026 a las 21:20, Amsodent Medical (<contacto@amsodentmedical.cl>) escribió:\r\n> Conoce la plataforma';
      expect(textoPropio(t)).toBe('Hola, me interesa. Saludos');
    });

    it('corta en la cita de Outlook y en «Enviado desde mi»', () => {
      expect(textoPropio('Sí, llámenme.\n\nDe: Amsodent <contacto@amsodentmedical.cl>\nEnviado: hoy')).toBe('Sí, llámenme.');
      expect(textoPropio('Ok gracias\nEnviado desde mi iPhone\n> cita')).toBe('Ok gracias');
      expect(textoPropio('Me interesa\n-- \nJuan Pérez\nGerente')).toBe('Me interesa');
    });

    it('quita etiquetas y la cita de un correo solo en HTML', () => {
      const h = '<div dir="ltr">Quiero <b>más</b> información&nbsp;por favor</div><br><div class="gmail_quote"><div>El mié escribió:</div><blockquote>…</blockquote></div>';
      expect(textoPropio(h, true)).toBe('Quiero más información por favor');
    });
  });

  describe('parteDeTexto', () => {
    it('prefiere el texto plano y salta los adjuntos', () => {
      const e = {
        type: 'multipart/mixed',
        childNodes: [
          { type: 'multipart/alternative', childNodes: [{ part: '1.1', type: 'text/plain' }, { part: '1.2', type: 'text/html' }] },
          { part: '2', type: 'text/plain', disposition: 'attachment' },
        ],
      };
      expect(parteDeTexto(e)).toEqual({ part: '1.1', html: false });
    });

    it('usa el HTML si no hay texto plano, y la parte 1 en un correo de una sola parte', () => {
      expect(parteDeTexto({ type: 'multipart/alternative', childNodes: [{ part: '1', type: 'text/html' }] })).toEqual({ part: '1', html: true });
      expect(parteDeTexto({ type: 'text/plain' })).toEqual({ part: '1', html: false });
      expect(parteDeTexto({ type: 'image/png' })).toBeNull();
    });
  });
});
