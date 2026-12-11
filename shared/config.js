// ===============================================================
//  CONFIGURACIÓN DE FIREBASE
//  Firebase → Configuración del proyecto → Tus apps → app web → firebaseConfig
//  Este bloque es público: está bien que vaya aquí.
// ===============================================================
export const firebaseConfig = {
  apiKey: 'AIzaSyAQQa0BqE2RuRD5uUGO84JhpLhMdwQgSYY',
  authDomain: 'comida-rapida-a2512.firebaseapp.com',
  projectId: 'comida-rapida-a2512',
  storageBucket: 'comida-rapida-a2512.firebasestorage.app',
  messagingSenderId: '608961260239',
  appId: '1:608961260239:web:15b182ea789b782d08a5ba',
};

// Correo de la cuenta del dueño (el mismo que pusiste en firestore.rules)
export const OWNER_EMAIL = 'CORREO-DEL-DUENO@gmail.com';

// Centro del mapa si el local todavía no marcó su ubicación (San José, Costa Rica)
export const DEFAULT_CENTER = [9.9325, -84.0796];
