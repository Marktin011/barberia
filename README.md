# Barber Booking

Sistema de reservas y gestión para barberías (un barbero): **web pública de reservas** + **panel privado**, con
**Google Calendar** (sincronización bidireccional) y **WhatsApp Cloud API** (confirmación, recordatorio 24 h antes, cancelaciones).
PWA instalable. Next.js (App Router) · React · TypeScript estricto · Tailwind CSS 4 · Supabase · Vercel.

> **Modelo de despliegue:** un proyecto Supabase + un despliegue Vercel **por barbería** (marca blanca). Aísla los datos de cada cliente y simplifica credenciales y RLS.

## Qué incluye

| Área | Contenido |
|---|---|
| Web pública (`/`) | Presentación, catálogo de servicios (con duración; los precios no se muestran al público), calendario con huecos reales, formulario, confirmación, horario y contacto |
| Cancelación (`/cita/[token]`) | Enlace único y aleatorio (256 bits, hash en BD, caduca al empezar la cita, plazo configurable), cancelación en dos pasos |
| Panel (`/admin`) | Resumen · Calendario (día/semana/mes, colores por estado, crear/editar/cancelar/bloquear) · Clientes (historial, visitas, última cita) · Servicios · Mensajes (log de WhatsApp) · Ajustes |
| Tiempo real | Supabase Realtime (respeta RLS): el panel se actualiza solo al reservar o cancelar |
| Google Calendar | OAuth 2.0 (permiso mínimo `calendar.events`), crear/actualizar/eliminar eventos, cambios externos bloquean la web, push + syncToken + reconciliación |
| WhatsApp | Plantillas aprobadas, cola con reintentos y deduplicación, registro de enviados/pendientes/fallidos, webhook con firma HMAC |
| PWA | Manifiestos (web y panel), iconos, service worker de caché segura, página offline, botón de instalación |

## 1. Puesta en marcha local

```bash
npm install
cp .env.example .env.local      # rellena las variables (ver sección 3)
npm run dev                     # http://localhost:3000
```

Sin variables de entorno la app arranca y muestra una pantalla de ayuda en vez de fallar.

## 2. Supabase

1. Crea un proyecto en <https://supabase.com>.
2. **Base de datos:** en *SQL Editor* ejecuta, en este orden, el contenido de:
   `supabase/migrations/0001_schema.sql` → `0002_functions.sql` → `0003_security.sql` → `0004_grants.sql` → `0005_email.sql` → `supabase/seed.sql` (3 servicios —Corte de pelo, Corte + barba, Arreglo de barba— y horario de ejemplo, editables desde el panel; si ya tenías los 4 antiguos, ejecuta `supabase/update-services.sql`).
   (Alternativa con la CLI: `supabase link` + `supabase db push`.)
3. **Claves:** *Project Settings → API Keys*: URL, clave publicable (`sb_publishable_…`) y clave secreta (`sb_secret_…`; también valen `anon`/`service_role`).
4. **Autenticación:** *Authentication → Sign In / Providers → Email*: **desactiva «Allow new users to sign up»**. En *URL Configuration* pon tu dominio como *Site URL*.
5. **Crea al barbero:** *Authentication → Users → Add user* (marca «Auto Confirm User»). Después, en el SQL Editor:
   ```sql
   insert into public.admin_users (user_id)
   select id from auth.users where email = 'barbero@tudominio.com';
   ```
   Solo los usuarios de `admin_users` pueden entrar al panel y leer datos (RLS).
6. Realtime ya queda activado para `bookings`, `availability_blocks` y `external_events` por la migración 0003.

## 3. Variables de entorno

Ver `.env.example` (todas comentadas). Resumen:

| Variable | Para qué |
|---|---|
| `NEXT_PUBLIC_APP_URL` | URL pública sin barra final (OAuth, webhooks, enlaces de WhatsApp) |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Cliente (navegador y servidor) |
| `SUPABASE_SECRET_KEY` | **Solo servidor.** Salta RLS |
| `TOKEN_ENCRYPTION_KEY` | AES-256-GCM de tokens: `openssl rand -base64 32` |
| `CRON_SECRET` | Protege `/api/cron/tick`: `openssl rand -hex 32` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | OAuth de Google |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | Correo con Gmail (gratis) |
| `RESEND_API_KEY`, `EMAIL_FROM` | Alternativa: correo con Resend (necesita dominio) |
| `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_API_VERSION` | Cloud API |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | Anti-bots opcional (Cloudflare Turnstile, gratis) |

## 4. Google Calendar

1. <https://console.cloud.google.com> → crea un proyecto → *APIs y servicios → Biblioteca* → activa **Google Calendar API**.
2. *Pantalla de consentimiento OAuth* → tipo **Externo** → añade el ámbito `https://www.googleapis.com/auth/calendar.events`.
3. ⚠️ **Estado de publicación: «En producción».** Si se queda en «Pruebas», Google **caduca el token a los 7 días** y la sincronización se romperá. En producción sin verificar, el barbero verá un aviso de «app no verificada» (válido para hasta 100 usuarios; basta con «Avanzado → Continuar»).
4. *Credenciales → Crear ID de cliente OAuth → Aplicación web*. URI de redirección autorizada: `https://TU_DOMINIO/api/google/callback`.
5. Copia ID y secreto a las variables de entorno y redespliega.
6. En el panel: *Ajustes → Google Calendar → Conectar Google Calendar*.
7. **Avisos push en tiempo real** (opcional pero recomendado): necesitan dominio propio con HTTPS y **verificado** en *Search Console* / *Verificación de dominios* de Google Cloud (un `*.vercel.app` no se puede verificar). Si fallan, la app **sigue sincronizando por sondeo** (cada minuto con el cron) y reconcilia por completo cada 24 h.

**Reglas de sincronización**
- La **base de datos manda** en las reservas hechas desde la web. Para mover o cancelar una cita hazlo **en el panel**; si se edita o borra el evento en Google, la app lo restaura para que coincida con la reserva.
- Cualquier otro evento ocupado de tu calendario (los «libres» no cuentan; los de día completo sí) **bloquea la web** en ese horario.
- Evitar bucles: cada evento propio lleva una marca privada, su ID es determinista (ID de la reserva) y se ignoran los ecos de nuestras propias escrituras (etag).

## 5. WhatsApp Cloud API

1. <https://developers.facebook.com> → crea una app de tipo *Business* → añade el producto **WhatsApp**.
2. Añade y verifica el **número** de la barbería (*WhatsApp → Configuración de la API*). Copia el **Phone number ID**.
3. **Token permanente:** *Business Settings → Usuarios del sistema* → crea uno (administrador), asígnale la app y la cuenta de WhatsApp y genera el token con los permisos `whatsapp_business_messaging` y `whatsapp_business_management`.
4. **App Secret:** *Configuración de la app → Básica*.
5. **Webhook:** *WhatsApp → Configuración* → URL `https://TU_DOMINIO/api/webhooks/whatsapp`, token de verificación = `WHATSAPP_VERIFY_TOKEN`; suscríbete al campo **messages** (estados de entrega).
6. **Plantillas:** en *WhatsApp Manager → Plantillas de mensajes* crea las 5 con el **nombre y texto exactos** que muestra *Ajustes → WhatsApp → «Plantillas que debes crear…»* (categoría *Utilidad*, idioma *Español*). Las de confirmación y recordatorio llevan un botón «Visitar sitio web» con URL dinámica `https://TU_DOMINIO/cita/{{1}}`. La revisión de Meta suele tardar minutos u horas.
7. En el panel: *Ajustes → WhatsApp* → activa el envío, indica tu móvil y pulsa **Probar conexión**.

Notas: WhatsApp exige consentimiento (el formulario incluye una casilla obligatoria) y plantillas aprobadas para escribir primero. Los mensajes fallidos y sus errores se ven en *Mensajes*, con botón de reintento.

## 5b. Correo electrónico (gratis)

Confirmación, recordatorio 24 h antes y cancelaciones por correo. El formulario pide el correo al cliente y se guarda en su ficha. Hay dos opciones; si `SMTP_*` está configurado se usa Gmail, si no, Resend.

**Opción A · Gmail (gratis, sin dominio) — recomendada para empezar**
1. Usa la cuenta de Gmail de la barbería (o crea una nueva solo para esto).
2. Activa la **verificación en dos pasos**: myaccount.google.com → Seguridad.
3. Crea una **contraseña de aplicación**: myaccount.google.com/apppasswords → nombre «Barber Booking» → copia las 16 letras (sin espacios).
4. Variables en Vercel: `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_USER=tucorreo@gmail.com`, `SMTP_PASS=` la contraseña de aplicación (marca *Sensitive*). `EMAIL_FROM` es opcional.
5. Los correos salen desde esa dirección de Gmail (con el nombre de la barbería) y las respuestas de los clientes le llegan a ella. Google limita los envíos por cuenta (unos cientos al día), de sobra para una barbería.
6. **Si caen en spam:** los filtros desconfían de los correos automáticos que enlazan a un `*.vercel.app` desde una cuenta nueva. Lo que más ayuda es **usar un dominio propio** para la web (unos 10 €/año), marcar los primeros correos como «No es spam» y pedir a los clientes que guarden el remitente. La web ya avisa de revisar el spam.

**Opción B · Resend** (3.000/mes gratis, pero necesita un dominio propio verificado; sin dominio solo entrega a tu propia cuenta)
1. Cuenta en <https://resend.com> → *Domains → Add Domain* y añade los registros DNS que indica.
2. *API Keys → Create API Key* → `RESEND_API_KEY`. `EMAIL_FROM` = `Barbería Norte <citas@tudominio.com>`.

**En las dos opciones**
- Ejecuta `supabase/migrations/0005_email.sql` en Supabase (una vez).
- Panel: *Ajustes → Correo electrónico* → activar, poner tu correo y **Enviar correo de prueba**.
- Los recordatorios salen desde la tarea periódica (sección 6), que debe ejecutarse cada minuto.

## 6. Tarea periódica (recordatorios y reintentos)

`/api/cron/tick` envía los recordatorios (24 h antes, con precisión de ~1 min), reintenta fallos, sondea Google y renueva el canal push.

- **Recomendado (gratis, en cualquier plan):** ejecuta `supabase/cron.sql` (pg_cron + pg_net, cada minuto).
- **Vercel Pro:** cambia el cron de `vercel.json` a `* * * * *`.
- **Vercel Hobby:** solo permite crons diarios; por eso `vercel.json` trae uno diario (red de seguridad). **Sin el cron de Supabase los recordatorios no saldrán a tiempo.**

## 7. Despliegue en Vercel

1. Importa el repositorio en Vercel (framework Next.js, sin cambios de build).
2. Añade todas las variables de entorno (Production). `NEXT_PUBLIC_APP_URL` = tu dominio final.
3. Asigna el dominio propio. Despliega.
4. Ejecuta `supabase/cron.sql`, conecta Google y comprueba WhatsApp desde *Ajustes*.
5. Haz una reserva de prueba desde el móvil y confírmala en el panel, en Google Calendar y en WhatsApp.

## 8. PWA

- La web y el panel son instalables (manifiestos separados: el panel se abre en `/admin`).
- El service worker (`public/sw.js`) **solo cachea estáticos públicos inmutables**; nunca HTML dinámico, el panel ni `/api/*`. Sin conexión solo se muestra `offline.html`: **las reservas exigen Internet** y se validan siempre en el servidor.
- Sustituye los iconos de `public/icons/` por los de la marca (192, 512, maskable 512, `apple-touch-icon`).

## 9. Seguridad (resumen)

- Clave secreta de Supabase y tokens solo en servidor (`server-only`); el navegador solo recibe la clave publicable.
- RLS en todas las tablas; el rol anónimo no lee reservas, clientes ni ajustes. Las funciones críticas solo las puede ejecutar la clave de servicio. Tablas de secretos (`calendar_connections`, `webhook_events`, `rate_limits`) sin acceso desde la API.
- Disponibilidad validada en servidor + restricción `EXCLUDE` en Postgres + bloqueo transaccional: **imposible** el doble reserva aunque haya peticiones simultáneas.
- Anti-fraude: señuelo anti-bots, Turnstile opcional, límites por IP y por teléfono (en BD), máximo de citas futuras por teléfono, validación estricta de nombres, comprobación de origen, bloqueo de clientes.
- Webhooks: WhatsApp verificado con HMAC-SHA256 (tiempo constante); Google con ID de canal + token secreto (hash). Ambos con deduplicación.
- Token de refresco de Google y token de cancelación cifrados (AES-256-GCM con contexto autenticado). No se guardan contraseñas de Google. OAuth con PKCE y `state` en cookie httpOnly.
- Cabeceras: CSP, HSTS, `X-Frame-Options: DENY`, `Referrer-Policy` (más estricta en `/cita/*`), `Permissions-Policy`.
- Panel: sesión validada contra Supabase Auth en cada petición + pertenencia a `admin_users` + RLS.

## 10. Pruebas

```bash
npm run typecheck                                   # TypeScript estricto
npm test                                            # unitarias (disponibilidad, DST, cifrado, teléfono, validación, WhatsApp, Google)
TEST_DATABASE_URL=postgres://… npm run test:db      # integración en Postgres real (base de datos VACÍA de pruebas)
```

Las pruebas de BD aplican las migraciones sobre un Postgres normal (con un *stub* de roles/`auth.uid()` de Supabase) y verifican: restricciones, 15 reservas simultáneas → solo 1, solapamientos, bloqueos, cancelación (avisos y recordatorios), cola sin duplicados entre workers, concurrencia optimista de sincronización y RLS por rol.

## 11. Estructura

```
supabase/            migraciones SQL, seed y cron
src/app/             rutas (web pública, /admin, /api, manifiestos)
src/lib/             disponibilidad, reservas, Google, WhatsApp, cola, seguridad
src/components/      UI (booking, admin, calendario, formularios, PWA)
tests/               unitarias y de BD
```

## 12. Venderlo a otra barbería (checklist)

1. Proyecto Supabase nuevo → migraciones + seed → usuario admin.
2. Despliegue Vercel nuevo con su dominio y variables.
3. Google Cloud (puede reutilizarse el proyecto con otro cliente OAuth) y número de WhatsApp propios del cliente.
4. Ajustes → Negocio: nombre, logo, textos, horario, servicios y política de privacidad (revisa `/privacidad` con asesoría legal).
5. Iconos y colores si se desea personalizar (`globals.css`, `public/icons`).

## 13. Limitaciones conocidas / siguientes pasos

- Un solo barbero por despliegue (multi-barbero y multi-negocio requieren evolucionar el modelo).
- No se verifica la propiedad del teléfono (p. ej. con un código por WhatsApp); se mitiga con límites y bloqueo de clientes.
- El logotipo se indica por URL (sin subida de archivos).
- La CSP usa `'unsafe-inline'` para scripts (requisito de la hidratación de Next); una CSP con *nonce* sería un endurecimiento adicional.
