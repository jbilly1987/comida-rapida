// ===============================================================
//  CONFIGURACIÓN DE FIREBASE
//  Firebase → Configuración del proyecto → Tus apps → app web → firebaseConfig
//  Este bloque es público: está bien que vaya aquí.
// ===============================================================
export const firebaseConfig = {
  apiKey: 'PEGAR-AQUI',
  authDomain: 'PEGAR-AQUI.firebaseapp.com',
  projectId: 'PEGAR-AQUI',
  storageBucket: 'PEGAR-AQUI.appspot.com',
  messagingSenderId: '',
  appId: '',
};

// Correo de la cuenta del dueño (el mismo que pusiste en firestore.rules)
export const OWNER_EMAIL = 'CORREO-DEL-DUENO@gmail.com';

// Centro del mapa si el local todavía no marcó su ubicación (San José, Costa Rica)
export const DEFAULT_CENTER = [9.9325, -84.0796];
