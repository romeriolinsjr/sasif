// ==================================================================
// Módulo: ambiente.js
// Responsabilidade: Decidir se o app usa o banco real ou o de teste.
// É o ÚNICO lugar com essa regra.
// ==================================================================

// O banco real só é usado no endereço publicado. Qualquer outro endereço,
// inclusive um desconhecido, usa o banco de teste.
export const EM_PRODUCAO =
  window.location.protocol === "https:" &&
  window.location.hostname === "romeriolinsjr.github.io" &&
  window.location.pathname.startsWith("/sasif/");
