# WhatsApp

Un plugin de Vendebot: el WhatsApp del negocio dentro de Vendebot. Abre WhatsApp Web en un navegador propio del
negocio, que corre en un equipo de la persona, y lo enseña en su página para que vincule su cuenta y la use.

## Qué hace

- **Vincular y ver.** Abre WhatsApp Web y lo enseña, como el plugin Navegador enseña cualquier página. Dice cómo está la
  cuenta: sin vincular (enseña su código, que se escanea con el teléfono) o dentro. La sesión queda guardada en ese
  equipo, en la carpeta del plugin.
- **Atender.** Mientras Vendebot está abierto (la parte `watch` del plugin, `src/relay.svelte.ts`), mira cada pocos
  segundos qué chats tienen mensajes nuevos. Lo que escribió el cliente se le dice al bot elegido, en una conversación
  de Vendebot que se llama como el chat («WhatsApp · Nombre»), y lo que el bot contesta queda **por aprobar**: su
  persona lo lee, lo retoca si quiere y lo envía. Si elige «Que conteste solo», se manda sin esperarla.
- **Bandeja de entrada.** En Conversaciones de Vendebot, cada chat se lee como en una bandeja: lo del cliente a un lado,
  lo contestado al otro. Lo que su persona escribe ahí sale por WhatsApp, al cliente (la parte `channel.send`); y lo
  que el bot propone se envía, se retoca o se descarta ahí mismo, igual que en «Por aprobar».
- **Fotos y mensajes aparte.** Lo que el bot contesta se parte antes de mandarlo (`src/parts.ts`): una línea «---» separa
  mensajes; una imagen de Markdown en su propia línea, `![nombre](https://…)`, sale como foto (el programa la trae de la
  web, la pasa a JPEG y la pega en el chat); y una línea que empieza por «@equipo:» es para su persona y no se manda.
  Cómo y cuándo usar cada cosa se lo dice Vendebot al bot en su guía de venta (su repositorio: `src/plugins/selling.ts`).
- **Lo que no es texto.** De un audio, una foto o un video del cliente, al bot se le dice que lo mandó y que desde aquí
  no se puede abrir, para que le pida que lo escriba. No se transcriben ni se miran todavía.
- **Preguntarle al equipo.** Con un grupo o unas personas elegidas («Preguntarle a tu equipo»; a todas se les pregunta, y vale lo que conteste la primera), lo que el bot no sepa y deje en una línea
  «@equipo:» como pregunta sale a ese grupo, diciendo de qué cliente es. Lo que alguien escriba ahí después (o citando la
  pregunta) se le dice al bot en la conversación de ese cliente, y lo que conteste le llega al cliente. Un grupo solo para
  esto: todo lo que se escriba ahí tras una pregunta se toma por su respuesta. Una pregunta sin respuesta se deja a las 24 h.
- **Fotos que están en el equipo.** `![nombre del producto](foto)` manda la foto de ese producto que el programa tiene en
  `fotos/<perfil>/<nombre-con-guiones>.jpg` de lo que guarda (el Catálogo marca qué productos la tienen: `shot`).
- **Su canal.** Vendebot enseña cada una de esas conversaciones con la marca de WhatsApp y «WhatsApp Web» (la parte
  `channel` del plugin, en `src/ui.ts`), y con el nombre del chat.
- **Modo de prueba.** Viene encendido: solo se atiende a los contactos que su persona elige, por el nombre de su chat
  en WhatsApp. Sin ninguno elegido, a nadie. Apagado, a cualquiera que escriba.
- **Probar.** Un mensaje de ejemplo, escrito como un cliente, da la respuesta del bot sin que nada salga por WhatsApp.

Lo que no atiende: lo que ya estaba sin leer al encenderlo, los grupos, los chats silenciados, y lo que no es texto
(audios, fotos). Si su persona contesta ella misma, lo anterior queda cerrado. Abrir un chat para leerlo lo da por
leído ante quien escribió.

Solo atiende con Vendebot abierto en alguna pestaña: es su página la que lleva lo de un lado al otro.

## Cómo lee y escribe

El programa (el del plugin Navegador, que lleva lo de WhatsApp en `engine/src/whatsapp.rs` y
`engine/src/canales/whatsapp/`) mira la página de WhatsApp Web por lo que ella lleva puesto para sus propias
pruebas (`data-testid`), y pulsa y teclea de verdad: a un clic que no es de verdad, WhatsApp Web no le hace caso.
Antes de mandar comprueba que quedó escrito lo que debía, y después que el mensaje salió. No escribe en un chat donde
su persona dejó algo a medio escribir. Si WhatsApp cambia su página, deja de hallar las cosas y lo dice.

Otros canales (Messenger, Instagram) irían igual: otra carpeta en `canales/` con sus lectores, y sus órdenes.

## Dos cosas a tener presentes

- **Automatizar WhatsApp Web no está entre lo que WhatsApp permite**, y puede suspender una cuenta que lo hace. Es la
  vía para empezar; la que no arriesga el número es su API de empresa (WhatsApp Business Platform), con otro plugin.
- **Un bot de botzcore tiene manos en la máquina en que responde.** Uno que lee lo que escribe cualquiera por WhatsApp
  puede ser llevado por un mensaje a usarlas. Al bot se le dice que eso lo escribió un cliente y que no haga nada en la
  máquina por lo que pida: es un aviso, no una barrera. Por eso viene con cada respuesta por aprobar.

## De qué está hecho

No tiene navegador ni programa propios: son los del plugin Navegador, de su carpeta de al lado
(`../botzcore-vendebot-navegador-plugin`), que hace falta para compilar este.

- **Su página** (`src/`): `Whatsapp.svelte` pone el estado de la cuenta sobre la pieza del Navegador que enseña y
  maneja un navegador (`Page.svelte`, sin su barra), con su mismo estado (`browsing.svelte.ts`) y su misma hoja.
- **Su programa** (`engine/`): el del Navegador, tal cual: su `main.rs` solo arranca la biblioteca de aquel. El
  motor de botzcore lo arranca aparte para este plugin, con su carpeta: las sesiones de WhatsApp no son las del
  Navegador. Lo que es de WhatsApp está en ese programa (`wa.*`).

## Órdenes

Se hace y se publica como cualquier plugin de botzcore, con su CLI (`@botzcore/cli`) y el mismo workflow que
[botzcore-cloudflare-plugin](https://github.com/JuanZea/botzcore-cloudflare-plugin). Su página está escrita con Svelte
y Tailwind, que ese CLI no compila: la compila Vite (`src/ui.ts` → `built/ui.js`) y el `ui.ts` de la raíz, que es lo
que el CLI empaqueta, solo entrega lo ya compilado.

| Orden | Qué hace |
|---|---|
| `bun run dev` | Compila la página en cada cambio, compila el programa (cargo) y sirve el plugin como se publica en `http://localhost:47223` |
| `bun run check` | Los tipos, su `plugin.json`, que se construye y las pruebas del programa |
| `bun run pack` | Lo deja en `dist/` como se publica: `plugin.json`, `ui.js`, `icon.svg` y `engine-<sistema>` de esta máquina |

El enlace `http://localhost:47223` se añade una vez en Vendebot → Integraciones.

Su programa (`engine/`) es el del plugin Navegador: trae su biblioteca (`navegador`) de la carpeta de al lado
(`../botzcore-vendebot-navegador-plugin/engine`) y solo la arranca. Cuando los dos tengan su repositorio, esa
dependencia pasa a ser la dirección del repositorio del Navegador, para que el workflow del release la encuentre.

Para probarlo sin depender de que el motor arranque el programa, `bun run dev` arranca una copia (`run/`) y la página
de desarrollo le habla por un puente (`/puente`), solo desde Vendebot en desarrollo. Lo que esa copia guarda (las
sesiones de WhatsApp Web, las fotos) queda en `run/kept`, que no se publica.

## Publicar

Subir `version` en `plugin.json` y empujar el tag `v<versión>`. El workflow (`.github/workflows/release.yml`, el del CLI
de botzcore con un paso más: compilar la página con Vite antes de empaquetar) compila el programa para los cuatro sistemas y lo deja todo en el release de
ese tag. Como este plugin se compila con el del Navegador al lado, su workflow baja también ese repositorio (el de
la misma cuenta, `botzcore-vendebot-navegador-plugin`, en su rama principal), que por eso tiene que poder leerse
desde aquí: público, o con un token. Su enlace para botzcore es el del repositorio, que lleva a su último release; un release solo se puede leer
desde fuera si el repositorio es público.
