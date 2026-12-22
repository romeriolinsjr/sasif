// ==================================================================
// Módulo: firebase.js
// Responsabilidade: Inicializar e exportar as instâncias do Firebase.
// ==================================================================

import { EM_PRODUCAO } from "./ambiente.js";

// Configuração do projeto REAL.
const configProducao = {
  apiKey: "AIzaSyBKDnfYqBV7lF_8o-LGuaLn_VIrb2keyh0",
  authDomain: "sasif-app.firebaseapp.com",
  projectId: "sasif-app",
  storageBucket: "sasif-app.firebasestorage.app",
  messagingSenderId: "695074109375",
  appId: "1:695074109375:web:0b564986ef12555091d30a",
};

// Configuração do projeto de TESTE (só dados fictícios).
const configTeste = {
  apiKey: "AIzaSyDd9GNeFoCJig1WiIEgKnJN2vdGr5YMDG8",
  authDomain: "sasif-teste.firebaseapp.com",
  projectId: "sasif-teste",
  storageBucket: "sasif-teste.firebasestorage.app",
  messagingSenderId: "191061785161",
  appId: "1:191061785161:web:d3e2ba3ea14bf9b53add98",
};

// Inicializa o Firebase
const app = firebase.initializeApp(EM_PRODUCAO ? configProducao : configTeste);

// Exporta os serviços que serão usados em outros módulos.
// A palavra 'export' permite que outras partes do código importem estas variáveis.
export const auth = firebase.auth();
export const db = firebase.firestore();
// No ambiente de teste não há Storage: 'storage' recebe um substituto que
// simula os anexos, assim que o módulo de teste termina de carregar.
export let storage = EM_PRODUCAO ? firebase.storage() : null;

if (!EM_PRODUCAO) {
  import("../teste/ambienteTeste.js")
    .then(({ iniciarAmbienteTeste }) => {
      storage = iniciarAmbienteTeste();
    })
    .catch((error) =>
      console.error("Falha ao carregar o ambiente de teste:", error)
    );
}
