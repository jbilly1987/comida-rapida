# Comida rápida · Pedidos a domicilio

Hecho igual que la Pescadería: **Firebase** para los datos y las cuentas, **GitHub** para guardar el código y **Cloudflare** para publicarlo. Las tres partes se instalan como app en el teléfono.

| Parte | Dirección | Quién la usa |
|---|---|---|
| Cliente | `/` | El público: menú, carrito, GPS, seguimiento con mapa, comprobante SINPE, calificación |
| Local | `/local/` | El dueño o administrador: pedidos en vivo, menú, cupones, repartidores, reportes, textos, ajustes |
| Repartidor | `/repartidor/` | Cada repartidor con su cuenta: entregas, Waze, GPS cada minuto |

## 1 · Firebase (una sola vez)

1. **console.firebase.google.com** → *Agregar proyecto* → `comida-rapida`.
2. **Firestore Database** → *Crear base de datos* → modo producción → ubicación `us-central` o la más cercana.
3. **Authentication** → *Comenzar* → *Método de acceso*: activar **Correo electrónico/contraseña** y **Anónimo**.
4. **Authentication → Usuarios → Agregar usuario**: tu correo y contraseña de dueño.
5. **Firestore → Reglas**: pegar todo el archivo `firestore.rules`, cambiar `CORREO-DEL-DUENO@gmail.com` por tu correo y tocar **Publicar**.
6. **Configuración del proyecto → Tus apps → Web (</>)** → registrar la app → copiar el bloque `firebaseConfig`.

## 2 · Conectar el código

En `shared/config.js`:
- pegar los datos de `firebaseConfig`
- poner tu correo de dueño en `OWNER_EMAIL` (el mismo de las reglas)

## 3 · Publicar (GitHub + Cloudflare, como la Pescadería)

1. Subir esta carpeta al repositorio `comida-rapida` en GitHub.
2. Cloudflare → *Workers y Pages* → *Crear* → conectar el repositorio `comida-rapida`. El archivo `wrangler.jsonc` ya está listo.
3. Cada cambio que se suba a GitHub se publica solo.

## 4 · Primer uso

1. Entrá a `/local/` con tu correo de dueño. La primera vez se crean solos los ajustes.
2. En **Menú** podés tocar **Cargar menú de ejemplo** para empezar rápido.
3. En **Ajustes**: nombre, logo, SINPE, WhatsApp, horario, zonas, pedido mínimo, **ubicación del local** y **radio de entrega**.
4. Tocá **Activar sonido de pedidos** cada vez que abras el panel.
5. Los repartidores entran a `/repartidor/`, crean su cuenta, y vos los aprobás en **Repartidores**.

## Cómo está protegido

- Los clientes piden sin crear cuenta (acceso anónimo de Firebase) y **solo ven sus propios pedidos**.
- Solo el dueño y los administradores aprobados entran al panel. Un repartidor solo ve los pedidos listos para salir y los suyos, y solo puede avanzar los suyos.
- Los comprobantes SINPE solo los ve el local.
- **Precios:** el teléfono del cliente calcula el total con el menú del momento. El panel lo vuelve a calcular y **avisa en rojo** si un total no coincide (por ejemplo, si alguien manipuló el pedido o cambiaste un precio mientras pedía). Para que el servidor lo calcule solo hace falta el plan de pago de Firebase.

## Avisos

- **Imágenes:** se guardan comprimidas dentro de la base de datos (el almacenamiento de archivos de Firebase pide plan de pago). Usá PNG sin fondo de tamaño normal; el sistema las reduce solo.
- **GPS del repartidor:** funciona con la página abierta y la pantalla encendida.
- **Plan gratis de Firebase:** alcanza de sobra para un negocio de pueblo (unos 50.000 lecturas y 20.000 escrituras por día).
