/**
 * Assinatura digital da Arqué Tech Solutions no console do navegador/Electron.
 * A flag hasLogged evita logs duplicados durante recargas parciais.
 */
let hasLogged = false;

export function logConsoleSignature() {
  if (hasLogged) return;
  hasLogged = true;

  console.log(
    '%c VoxPad %c por Arqué Tech Solutions ',
    'background: #0c0a08; color: #c9a45a; font-weight: 600; padding: 4px 8px; border: 1px solid #c9a45a; border-radius: 3px 0 0 3px;',
    'background: #c9a45a; color: #0c0a08; font-weight: 600; padding: 4px 8px; border: 1px solid #c9a45a; border-radius: 0 3px 3px 0;'
  );
  console.log(
    '%cCódigo próprio · Zero bibliotecas de UI · https://instagram.com/arque.tech',
    'color: #8f8a84; font-size: 11px;'
  );
}
