//! El programa del plugin WhatsApp, que el motor de botzcore arranca en la máquina: es el del plugin Navegador (su
//! biblioteca), que ya sabe abrir WhatsApp Web en un navegador de esa máquina, leer sus chats y escribir en ellos. El
//! motor lo arranca aparte para este plugin, con su carpeta y sus sesiones propias.

fn main() {
    navegador::main();
}
